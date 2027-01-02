/**
 * Goes through the built site (`bun run build:site`) the way a visitor does, with real clicks: the
 * sample from the start card, a head with its points marked, the visitor's own recording, the help,
 * and the download. Fails on a page error, a missing file, or a request to any other host.
 *
 *   bun tools/site-check.ts [--url http://127.0.0.1:5332/articurig/] [--shots <dir>]
 *     [--audio take.m4a --text "The words the take says"]
 *
 * Needs the site served at --url (any static server) and Google Chrome. --shots keeps a picture of
 * each step; points.jpg, line.jpg (cropped to the
 * recording box) and preview.jpg are the ones in samples/help.
 */
import { chromium } from "playwright-core";
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const url = arg("--url", "http://127.0.0.1:5332/articurig/")!;
const shots = arg("--shots");
const audio = arg("--audio"), text = arg("--text");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const bad: string[] = [];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--ignore-gpu-blocklist", "--use-angle=metal"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", (e) => bad.push(`page error: ${e.message}`));
page.on("response", (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
page.on("request", (r) => /^https?:/.test(r.url()) && new URL(r.url()).host !== new URL(url).host && bad.push(`left the site: ${r.url()}`));
page.setDefaultTimeout(12000);
const shot = async (name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, name), ...(name.endsWith(".jpg") ? { type: "jpeg" as const, quality: 84 } : {}) });
};
const click = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first().click();
const download = async () => {
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /^Download/ }).click()]);
  const size = statSync((await d.path())!).size;
  console.log(`downloaded ${d.suggestedFilename()}, ${Math.round(size / 1024)} KB`);
  if (size < 50000) bad.push(`${d.suggestedFilename()} is only ${size} bytes`);
};

/** Let the line end, press Play again, and see that the face still moves. */
const replays = async (name: string) => {
  await page.evaluate(() => {
    const a = document.querySelector("audio")!;
    a.currentTime = a.duration - 0.25;
    return a.play();
  });
  await page.waitForFunction(() => document.querySelector("audio")!.ended);
  await page.waitForTimeout(200);
  await page.locator(".rg-play").click();
  await page.waitForFunction(() => document.querySelector("audio")!.currentTime > 0.1);
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(150);
    seen.add((await page.locator(".rg-preview-heads canvas").first().screenshot()).toString("base64"));
  }
  if (seen.size < 3) bad.push(`${name}: the face stays still when the line is played again`);
};

try {
  await page.goto(url);
  await page.getByRole("heading", { name: "Make a character say your line" }).waitFor();
  // it opens on a face that is ready to talk, with nothing clicked
  await page.getByRole("link", { name: "Download woman-rabiat_hello.glb" }).waitFor();
  await page.waitForTimeout(1500);
  await shot("start.png");
  await click("Play");
  await page.waitForFunction(() => document.querySelector("audio")!.currentTime > 0.5);
  await shot("talking.png");
  await click("Help");
  await page.getByRole("heading", { name: "How to use ArticuRig" }).waitFor();
  await page.waitForTimeout(500);
  await shot("help.png");
  await page.getByText("There is no tongue or teeth").click();
  await click("Close");

  for (const name of ["Woman", "Man", "Woman in hijab", "Cartoon"] as const) {
    await page.goto(url);
    await click(name);
    const file = { Woman: "woman", Man: "man", "Woman in hijab": "hijab", Cartoon: "rain" }[name];
    await page.getByRole("link", { name: new RegExp(`^Download ${file}-`) }).waitFor();
    await download();
    await page.locator(".rg-play").waitFor();
    await replays(name);
    await page.waitForTimeout(600);
    await shot(`sample-${name.toLowerCase().replaceAll(" ", "-")}.png`);
  }
  const guide = await browser.newPage();
  guide.on("response", (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
  await guide.goto(new URL("guide.html", url).href);
  if (shots) await guide.screenshot({ path: join(shots, "guide.png"), fullPage: true });
  await guide.close();

  // a pick made while another character is loading wins
  await page.goto(url);
  await click("Man");
  await click("Plain head");
  await page.getByText("Mark them for me").waitFor();
  await page.waitForTimeout(600);
  await click("Mark them for me");
  // it goes to the preview by itself; back to the points for the picture, and to add a recording
  await page.locator(".rg-play").waitFor();
  await click("Change points");
  await page.getByText("9/9").waitFor();
  await page.waitForTimeout(1500);
  await shot("points.jpg");
  if (audio && text) {
    await page.locator('input[type=file][accept^="audio"]').setInputFiles(audio);
    await page.getByPlaceholder("The words the recording says").fill(text);
    await click("Line it up");
    await page.getByText(/^Lined up/).waitFor();
    await page.getByText(/^Lined up/).scrollIntoViewIfNeeded();
    await shot("line.jpg");
  } else await click("Rig and animate");
  await page.getByRole("link", { name: /^Download/ }).waitFor();
  await download();
  await page.locator(".rg-play").waitFor();
  await page.waitForTimeout(1900);
  await shot("preview.jpg");

  // a file that isn't a character: a readable error with somewhere to go
  await page.locator('input[type=file][accept^=".glb"]').setInputFiles({ name: "notes.glb", mimeType: "model/gltf-binary", buffer: Buffer.from("not a model") });
  await page.getByRole("alert").waitFor();
  console.log("error shown:", (await page.getByRole("alert").innerText()).replace(/\n/g, " | "));
  const link = await page.getByRole("link", { name: "Report it" }).getAttribute("href");
  if (!link?.startsWith("https://github.com/RabiatS/articurig/issues/new?")) bad.push(`report link: ${link}`);
  await page.getByRole("alert").scrollIntoViewIfNeeded();
  await shot("error.png");
} catch (e) {
  await shot("stuck.png");
  bad.push(String(e));
} finally {
  await browser.close();
}
if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log("the site works: sample, marked head, help, downloads; nothing left the page's own host");
