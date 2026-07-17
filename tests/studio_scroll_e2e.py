from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOTS = ROOT / "tests" / "screenshots"


def inspect(page):
    return page.locator(".main-content").evaluate(
        """element => ({
            clientHeight: element.clientHeight,
            scrollHeight: element.scrollHeight,
            scrollTop: element.scrollTop,
            overflowY: getComputedStyle(element).overflowY,
            topbarHeight: document.querySelector('.topbar')?.getBoundingClientRect().height,
            buttonBottom: document.querySelector('.generate-button')?.getBoundingClientRect().bottom,
            viewportHeight: window.innerHeight,
        })"""
    )


def run():
    with sync_playwright() as playwright:
        console_errors = []
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        for width, height in ((1440, 720), (1100, 620), (820, 620), (390, 700)):
            page = browser.new_page(viewport={"width": width, "height": height})
            page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
            page.goto("http://127.0.0.1:8787/studio")
            page.wait_for_load_state("networkidle")
            expect(page.get_by_role("button", name="生成并保存初稿")).to_be_attached()
            before = inspect(page)
            print(f"{width}x{height} before: {before}")
            assert before["clientHeight"] == height - before["topbarHeight"], "主内容区应被限制在顶栏下方的可视高度内"
            assert before["scrollHeight"] > before["clientHeight"], "创作工坊内容应产生可滚动区域"
            page.locator(".main-content").evaluate("element => element.scrollTop = element.scrollHeight")
            page.wait_for_timeout(700)
            after = inspect(page)
            print(f"{width}x{height} after: {after}")
            maximum = after["scrollHeight"] - after["clientHeight"]
            assert abs(after["scrollTop"] - maximum) <= 2, "主内容区必须能够滚动到底部"
            button = page.get_by_role("button", name="生成并保存初稿")
            button.scroll_into_view_if_needed()
            page.wait_for_timeout(700)
            box = button.bounding_box()
            assert box and box["y"] >= before["topbarHeight"] and box["y"] + box["height"] <= height, "生成按钮应能滚动到可视区域"
            page.screenshot(path=SCREENSHOTS / f"studio-scroll-{width}x{height}.png", full_page=False)
            page.close()
        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("STUDIO SCROLL E2E PASS")


if __name__ == "__main__":
    run()
