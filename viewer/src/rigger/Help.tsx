/**
 * Help for the person using the rigger: the three-step start shown before a character is loaded,
 * and the guide behind the Help button (steps with pictures, common problems, where to report one).
 */
import { useEffect, useRef } from "react";
import { MAX_SPEECH_S } from "./voice.ts";

const REPO = "https://github.com/RabiatS/articurig";
const BASE = import.meta.env.BASE_URL;

/** A new issue with the error and the browser already filled in; the person reads it before sending. */
export function reportUrl(error?: string): string {
  const body = ["**What I was doing**", "", "", "**What went wrong**", error ?? "", "", "**My character** (where it's from, .glb or .fbx)", "", "", `Browser: ${navigator.userAgent}`].join("\n");
  return `${REPO}/issues/new?${new URLSearchParams({ title: error ? error.slice(0, 80) : "", body })}`;
}

export function QuickStart({ onSample, onHelp }: { onSample: () => void; onHelp: () => void }) {
  return (
    <div className="rg-start">
      <h2>Make your character say your line</h2>
      <ol>
        <li>
          <b>Bring a character.</b> Drop a .glb or .fbx anywhere on this page. Mixamo characters work.
        </li>
        <li>
          <b>Add your recording</b> and type the words it says.
        </li>
        <li>
          <b>Download</b> the character with the mouth animated, for Blender and other tools that open .glb.
        </li>
      </ol>
      <div className="rg-row">
        <button type="button" className="chip on amber" onClick={onSample}>
          Try it with a sample
        </button>
        <button type="button" className="chip" onClick={onHelp}>
          How it works
        </button>
      </div>
      <p>Free, no account. Your character and your voice stay on your computer: nothing is uploaded.</p>
    </div>
  );
}

const PROBLEMS: [string, React.ReactNode][] = [
  ["My character is lying down or facing away", "It has to stand upright and face forward (+Z). Turn it in Blender, apply the rotation (Ctrl+A, Rotation), and export it again."],
  ["It came in grey, with no textures", "The textures are in separate files the page can't see. In Blender, export as .glb, which packs them in. From Mixamo, pick FBX Binary."],
  ["It doesn't find my face shapes", "Shapes are found by name: ARKit (jawOpen, mouthFunnel), Oculus (viseme_aa), VRChat (vrc.v_aa), VRoid or VRM. With other names, mark the points instead."],
  ["There is no tongue or teeth in my character", "That's fine. Without a tongue mesh the two tongue points are skipped."],
  ["The lips tear, or part of the face moves with the jaw", "Check step 2, Parts: the face must be Skin, and eyes, brows, beard and hair must ride the head. Then choose Change points and put the lip points at the middle of each lip, where it sticks out most."],
  ["The mouth is out of sync", "The script has to match what is said, word for word, including repeats and ums. Music or noise under the voice also throws it off. For a small offset, use Mouth lead in the Animation settings."],
  ["My recording is too long", `Each one can hold up to ${MAX_SPEECH_S} seconds of speech. Cut it into lines and add them together: one line of script per file, in file-name order.`],
  ["Can it speak another language?", "English only for now."],
  ["The face doesn't blink or move its brows", "ArticuRig only animates the mouth, jaw, tongue and throat. Add the rest on top: the line is a clip of its own."],
  ["How do I use the file?", "Blender: File, Import, glTF 2.0, then press play (set the scene to the frame rate you picked first). Add your recording to the timeline: the sound isn't in the file. Unity, Unreal and Godot can import .glb too, but we haven't tested those yet."],
];

export function Help({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="rg-help" aria-labelledby="rg-help-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      {open && (
        <div className="rg-help-in">
          <header>
            <h2 id="rg-help-title">How to use ArticuRig</h2>
            <button type="button" className="chip" onClick={onClose}>
              Close
            </button>
          </header>
          <ol className="rg-help-steps">
            <li>
              <img src={`${BASE}help/points.jpg`} alt="A head with coloured points on its lips, mouth corners and chin" />
              <div>
                <h3>1. Load a character and mark its mouth</h3>
                <p>Drop in a .glb or .fbx. If it already has face shapes, there is nothing to mark. If not, click each point the list asks for: lips, corners, chin, jaw hinge, throat and tongue. The camera moves to the right place for each one. Click a finished point in the list to place it again.</p>
              </div>
            </li>
            <li>
              <img src={`${BASE}help/line.jpg`} alt="The recording and script fields, with a line lined up" />
              <div>
                <h3>2. Add your recording</h3>
                <p>Choose the sound file, type exactly what it says, and press Line it up. Pick the CHIMERA body closest to the voice: male, female or child. You can also use one of the sample lines.</p>
              </div>
            </li>
            <li>
              <img src={`${BASE}help/preview.jpg`} alt="The finished character talking beside a cutaway of its mouth" />
              <div>
                <h3>3. Animate, check, download</h3>
                <p>The preview plays the same animation you download. To change it, open Animation: frame rate, how strongly the lips and jaw move, smoothing, and how far ahead of the sound the mouth goes. Your character's own skeleton and animations are kept.</p>
              </div>
            </li>
          </ol>
          <h3>Common problems</h3>
          <div className="rg-help-faq">
            {PROBLEMS.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <h3>Still stuck?</h3>
          <p>
            <a href={reportUrl()} target="_blank" rel="noreferrer">
              Report a problem
            </a>{" "}
            on GitHub (needs a free account), and say where your character is from. Reports are public, so only attach files you're happy to share.
          </p>
          <p className="rg-help-credit">
            Made by Rabiat Sadiq. The voice model is{" "}
            <a href="https://github.com/jamesondh/chimera-vocal-synth" target="_blank" rel="noreferrer">
              CHIMERA
            </a>{" "}
            by Jameson Hodge. Sample heads from MakeHuman, sample voices from CMU ARCTIC.{" "}
            <a href={REPO} target="_blank" rel="noreferrer">
              Code, licence and credits
            </a>
            . What you make with it is yours.
          </p>
        </div>
      )}
    </dialog>
  );
}
