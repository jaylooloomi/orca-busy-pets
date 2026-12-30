"""Render the Busy Pets demo videos and README previews from index.html.

Needs Python 3 with Playwright (Chromium) and ffmpeg on PATH. Run from anywhere; the results go to docs/media.
  python render.py video en            python render.py preview en
  python render.py video zh-Hant       python render.py preview zh-Hant
  python render.py still en --mode main --at 0,4500 --out-dir <folder>
Frames go straight to ffmpeg, so nothing temporary is written. --jobs sets how many browsers draw at once.
"""
import argparse
import asyncio
import base64
import functools
import http.server
import pathlib
import threading

from playwright.async_api import async_playwright

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[3]
NAMES = {"en": "busy-pets-en", "zh-Hant": "busy-pets-zh-TW"}
# 60 fps makes every step (1000, 750, 500, 350, 250 ms) a whole number of frames; 20 fps does for the preview's 500 ms.
FPS = {"video": 60, "preview": 20}
CODEC = {
    "video": ["-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow",
              "-crf", "20", "-tune", "animation", "-colorspace", "bt709", "-color_primaries", "bt709",
              "-color_trc", "bt709", "-movflags", "+faststart", "-an"],
    "preview": ["-vf", "scale=960:540:flags=lanczos", "-c:v", "libwebp_anim", "-quality", "80",
                "-compression_level", "6", "-loop", "0", "-an"],
}


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def log_message(self, *args):
        pass


async def open_page(playwright, port, lang, mode):
    browser = await playwright.chromium.launch()
    page = await browser.new_page(viewport={"width": 1920, "height": 1080})
    page.on("pageerror", lambda error: print("page error:", error))
    await page.goto(f"http://127.0.0.1:{port}/{HERE.relative_to(REPO).as_posix()}/index.html?lang={lang}&mode={mode}")
    await page.wait_for_function("window.READY", timeout=15000)
    page.capture = await page.context.new_cdp_session(page)
    return page


async def frame(page, ms):
    await page.evaluate("ms => window.renderAt(ms)", ms)
    # The same pixels as page.screenshot(), in about half the time.
    shot = await page.capture.send("Page.captureScreenshot", {"format": "png", "optimizeForSpeed": True})
    return base64.b64decode(shot["data"])


async def stills(args, port):
    out = pathlib.Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as playwright:
        page = await open_page(playwright, port, args.lang, args.mode)
        for ms in map(int, args.at.split(",")):
            (out / f"{args.lang}-{args.mode}-{ms:05d}.png").write_bytes(await frame(page, ms))


async def movie(args, port):
    fps = FPS[args.kind]
    out = REPO / "docs/media" / (NAMES[args.lang] + (".mp4" if args.kind == "video" else ".webp"))
    ffmpeg = await asyncio.create_subprocess_exec(
        "ffmpeg", "-y", "-v", "error", "-f", "image2pipe", "-framerate", str(fps), "-c:v", "png", "-i", "-",
        *CODEC[args.kind], str(out), stdin=asyncio.subprocess.PIPE)
    async with async_playwright() as playwright:
        pages = await asyncio.gather(*(open_page(playwright, port, args.lang, "main" if args.kind == "video" else "preview")
                                       for _ in range(args.jobs)))
        count = await pages[0].evaluate("window.DURATION") * fps // 1000
        ready = [asyncio.get_running_loop().create_future() for _ in range(count)]
        ahead = asyncio.Semaphore(args.jobs * 6)
        numbers = iter(range(count))

        async def draw(page):
            while True:
                await ahead.acquire()
                i = next(numbers, None)
                if i is None:
                    ahead.release()
                    return
                ready[i].set_result(await frame(page, i * 1000 / fps))

        async def write():
            for i in range(count):
                ffmpeg.stdin.write(await ready[i])
                await ffmpeg.stdin.drain()
                ready[i] = None
                ahead.release()
            ffmpeg.stdin.close()

        await asyncio.gather(write(), *(draw(page) for page in pages))
    if await ffmpeg.wait():
        raise SystemExit("ffmpeg failed")
    print(f"{out.name}: {count} frames, {count / fps:g} s, {out.stat().st_size} bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("kind", choices=["video", "preview", "still"])
    parser.add_argument("lang", choices=list(NAMES))
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--mode", choices=["main", "preview"], default="main", help="still only")
    parser.add_argument("--at", default="0", help="still only: times in ms, separated by commas")
    parser.add_argument("--out-dir", default=".", help="still only")
    args = parser.parse_args()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(REPO)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    asyncio.run((stills if args.kind == "still" else movie)(args, server.server_address[1]))
    server.shutdown()


if __name__ == "__main__":
    main()
