//! `chimera-export`: make CHIMERA say a line of English and write what it did.
//!
//! For `--out out/line` it writes:
//! - `out/line.wav`: the voice, 48 kHz mono 16-bit.
//! - `out/line.json`: the 17 articulator tracks at 100 Hz, every planned sound with its start and
//!   end, the words, and the settings used.
//! - `out/line.tele`: the voice's whole telemetry (CHIMERA's `CHTL` v1 file), which CHIMERA's 3D
//!   head replays exactly as the engine moved.
//!
//! The text path is the one `chimera render text` uses (CMUdict G2P, the phrase planner from
//! t0 = 50 ms, the body's speaking pitch). The articulator and telemetry recorders follow
//! `crates/chimera-cli/src/render.rs` in the vendored CHIMERA (MIT, Jameson Hodge).

use chimera::anatomy::human::{ArticKey, BODY_CHILD, BODY_FEMALE, BODY_MALE, BodyMix, HumanBody, N_ARTIC};
use chimera::math::js_round;
use chimera::phonetics::english::EnglishG2P;
use chimera::phonetics::planner::{PhraseInput, PlanOptions, plan_phrases};
use chimera::voice::human_voice::{HumanVoice, SCOPE_POINTS, SourcePatch, VoiceTelemetry};
use std::io::Read;

const FS: f64 = 48000.0;
/// articulator frames per second in the JSON
const ARTIC_RATE: usize = 100;
/// telemetry frame spacing in samples: the live app's cadence (and the CLI's)
const TELE_HOP: usize = 768;
/// points kept of the 256-point glottal scope in a telemetry frame
const TELE_SCOPE: usize = 32;
const TELE_VERSION: u32 = 1;

struct Args {
    text: String,
    out: String,
    body: String,
    f0: Option<f64>,
    rate: Option<f64>,
    dict: String,
}

fn usage() -> String {
    "usage: chimera-export --text \"English text.\" --out <stem> [--body male|female|child] [--f0 Hz] [--rate x] [--dict cmudict.txt.gz]".into()
}

fn parse_args() -> Result<Args, String> {
    let mut a = Args {
        text: String::new(),
        out: String::new(),
        body: "male".into(),
        f0: None,
        rate: None,
        dict: format!("{}/../../vendor/chimera/public/data/cmudict.txt.gz", env!("CARGO_MANIFEST_DIR")),
    };
    let mut it = std::env::args().skip(1);
    while let Some(k) = it.next() {
        let mut v = || it.next().ok_or_else(|| format!("{k} needs a value\n{}", usage()));
        match k.as_str() {
            "--text" => a.text = v()?,
            "--out" => a.out = v()?,
            "--body" => a.body = v()?,
            "--f0" => a.f0 = Some(v()?.parse().map_err(|e| format!("--f0: {e}"))?),
            "--rate" => a.rate = Some(v()?.parse().map_err(|e| format!("--rate: {e}"))?),
            "--dict" => a.dict = v()?,
            "-h" | "--help" => return Err(usage()),
            _ => return Err(format!("unknown argument {k:?}\n{}", usage())),
        }
    }
    if a.text.trim().is_empty() || a.out.is_empty() {
        return Err(usage());
    }
    Ok(a)
}

fn body(name: &str) -> Result<(HumanBody, BodyMix), String> {
    match name {
        "male" => Ok((BODY_MALE, BodyMix::new(0.0, 0.0))),
        "female" => Ok((BODY_FEMALE, BodyMix::new(1.0, 0.0))),
        "child" => Ok((BODY_CHILD, BodyMix::new(0.0, 1.0))),
        _ => Err(format!("unknown body {name:?}; have male, female, child")),
    }
}

/// The speaking pitch `chimera render text` uses for each body.
fn default_f0(name: &str) -> f64 {
    match name {
        "female" => 205.0,
        "child" => 250.0,
        _ => 112.0,
    }
}

fn load_g2p(path: &str) -> Result<EnglishG2P, String> {
    let gz = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    let mut text = String::new();
    flate2::read::GzDecoder::new(&gz[..]).read_to_string(&mut text).map_err(|e| format!("{path}: {e}"))?;
    let mut g = EnglishG2P::new();
    g.load_dict(&text);
    Ok(g)
}

/// The voice's telemetry over time, in CHIMERA's `CHTL` v1 layout (see the vendored
/// `src/show/tele.ts`): frame i is the state at sample i·hop, frame 0 before any sound.
struct TeleRecorder {
    t: VoiceTelemetry,
    data: Vec<f32>,
    frames: u32,
    n_ph: usize,
    n_or: usize,
}

impl TeleRecorder {
    fn new(v: &mut HumanVoice) -> Self {
        let mut r = TeleRecorder { t: VoiceTelemetry::default(), data: Vec::new(), frames: 0, n_ph: 0, n_or: 0 };
        v.telemetry(&mut r.t);
        r.n_ph = r.t.ph_areas.len();
        r.n_or = r.t.or_areas.len();
        r.push_current();
        r
    }

    fn frame_len(&self) -> usize {
        11 + N_ARTIC + 3 * (self.n_ph + self.n_or) + 2 * TELE_SCOPE
    }

    fn snap(&mut self, v: &mut HumanVoice) -> Result<(), String> {
        v.telemetry(&mut self.t);
        if self.t.ph_areas.len() != self.n_ph || self.t.or_areas.len() != self.n_or {
            return Err("the airway's section count changed during the render".into());
        }
        self.push_current();
        Ok(())
    }

    fn push_current(&mut self) {
        let t = &self.t;
        let d = &mut self.data;
        d.extend(
            [t.ph_len, t.or_len, t.velum_port, t.f0, t.voicing, t.p_lung, t.out_rms, t.noise_level, t.noise_node as f64, t.gate, t.clock]
                .map(|x| x as f32),
        );
        for arr in [&t.artic, &t.ph_areas, &t.or_areas, &t.pressure_rms, &t.flow] {
            d.extend_from_slice(arr);
        }
        let step = SCOPE_POINTS / TELE_SCOPE;
        for arr in [&t.glottal_area, &t.glottal_flow] {
            d.extend((0..TELE_SCOPE).map(|i| arr[i * step]));
        }
        self.frames += 1;
    }

    fn bytes(&self, body: BodyMix) -> Vec<u8> {
        let mut b = Vec::with_capacity(48 + 4 * self.data.len());
        b.extend_from_slice(b"CHTL");
        for x in [
            TELE_VERSION,
            FS as u32,
            TELE_HOP as u32,
            self.frames,
            self.frame_len() as u32,
            N_ARTIC as u32,
            self.n_ph as u32,
            self.n_or as u32,
            TELE_SCOPE as u32,
        ] {
            b.extend_from_slice(&x.to_le_bytes());
        }
        for x in [body.female as f32, body.child as f32] {
            b.extend_from_slice(&x.to_le_bytes());
        }
        for x in &self.data {
            b.extend_from_slice(&x.to_le_bytes());
        }
        b
    }
}

/// Render every sample, taking an articulator frame each 1/ARTIC_RATE s (plus one at the end) and
/// a telemetry frame each TELE_HOP samples. The voice renders in 128-sample blocks as the CLI's
/// does, cut short at each frame boundary; the sound is the same either way.
fn render_tracked(v: &mut HumanVoice, out: &mut [f32]) -> Result<(Vec<Vec<f64>>, TeleRecorder), String> {
    let a_hop = FS as usize / ARTIC_RATE;
    let frame = |v: &HumanVoice| ArticKey::ALL.iter().map(|k| js_round(v.artic.x.get(*k) * 1e4) / 1e4).collect::<Vec<f64>>();
    let mut frames = vec![frame(v)];
    let mut rec = TeleRecorder::new(v);
    let n = out.len();
    let (mut pos, mut next_a, mut next_t) = (0usize, a_hop, TELE_HOP);
    while pos < n {
        let end = n.min(next_a).min(next_t);
        for block in out[pos..end].chunks_mut(128) {
            v.render(block);
        }
        pos = end;
        if pos == next_a || pos == n {
            frames.push(frame(v));
            next_a += a_hop;
        }
        if pos == next_t {
            rec.snap(v)?;
            next_t += TELE_HOP;
        }
    }
    Ok((frames, rec))
}

fn write_wav(path: &str, x: &[f32]) -> Result<(), String> {
    let n = x.len() as u32;
    let mut b = Vec::with_capacity(44 + 2 * x.len());
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + 2 * n).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes()); // PCM
    b.extend_from_slice(&1u16.to_le_bytes()); // mono
    b.extend_from_slice(&(FS as u32).to_le_bytes());
    b.extend_from_slice(&(FS as u32 * 2).to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(2 * n).to_le_bytes());
    for &s in x {
        let v = (s.clamp(-1.0, 1.0) * 32767.0).round() as i16;
        b.extend_from_slice(&v.to_le_bytes());
    }
    std::fs::write(path, b).map_err(|e| format!("{path}: {e}"))
}

fn run() -> Result<(), String> {
    let a = parse_args()?;
    let (b, mix) = body(&a.body)?;
    let f0 = a.f0.unwrap_or_else(|| default_f0(&a.body));
    let g = load_g2p(&a.dict)?;
    let phrases = g.to_phrases(&a.text);
    if phrases.is_empty() {
        return Err(format!("no words to say in {:?}", a.text));
    }

    let inputs: Vec<PhraseInput> = phrases
        .iter()
        .map(|p| PhraseInput { segments: p.segments.clone(), intonation: Some(p.intonation), pause: Some(p.pause) })
        .collect();
    let plan = plan_phrases(
        &inputs,
        &PlanOptions { body: a.body.as_str().into(), t0: 0.05, f0: Some(f0), rate: a.rate, english_speech: true, ..Default::default() },
    );

    let mut voice = HumanVoice::new(FS, b, 2);
    voice.set_source(&SourcePatch::f0(f0));
    voice.schedule(&plan.gestures);
    let total = js_round(FS * (plan.end + 0.3)) as usize;
    let mut out = vec![0f32; total];
    let (frames, rec) = render_tracked(&mut voice, &mut out)?;

    // the input sounds in order, each with the word it ends (if any), for matching to the plan
    let mut input_segments = Vec::new();
    let mut words = Vec::new();
    for p in &phrases {
        let mut w = p.words.iter();
        for s in &p.segments {
            let word = if s.word_end == Some(true) { w.next().cloned() } else { None };
            input_segments.push(serde_json::json!({ "ipa": s.ipa, "stress": s.stress, "wordEnd": word }));
        }
        words.extend(p.words.iter().cloned());
    }

    let peak = out.iter().fold(0f32, |m, s| m.max(s.abs()));
    let stem = a.out.strip_suffix(".wav").unwrap_or(&a.out).to_string();
    if let Some(dir) = std::path::Path::new(&stem).parent()
        && !dir.as_os_str().is_empty()
    {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    write_wav(&format!("{stem}.wav"), &out)?;
    std::fs::write(format!("{stem}.tele"), rec.bytes(mix)).map_err(|e| format!("{stem}.tele: {e}"))?;
    let j = serde_json::json!({
        "format": "articurig.chimera-line",
        "version": 1,
        "text": a.text,
        "body": a.body,
        "f0": f0,
        "rate": a.rate,
        "sampleRate": FS,
        "duration": total as f64 / FS,
        "peak": peak,
        "artic": { "rate": ARTIC_RATE, "keys": ArticKey::NAMES, "frames": frames },
        "segments": plan.segments,
        "inputSegments": input_segments,
        "words": words,
        "tele": { "file": format!("{}.tele", std::path::Path::new(&stem).file_name().unwrap().to_string_lossy()), "hop": TELE_HOP, "frames": rec.frames },
    });
    std::fs::write(format!("{stem}.json"), j.to_string()).map_err(|e| format!("{stem}.json: {e}"))?;
    println!(
        "{stem}: {:.2} s, peak {peak:.3}, {} sounds, {} artic frames, {} tele frames",
        total as f64 / FS,
        plan.segments.len(),
        frames.len(),
        rec.frames
    );
    Ok(())
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            std::process::ExitCode::FAILURE
        }
    }
}
