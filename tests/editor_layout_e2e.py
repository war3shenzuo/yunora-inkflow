from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOTS = ROOT / "tests" / "screenshots"
BASE_URL = "http://127.0.0.1:8787"


def inspect_layout(page):
    return page.locator(".editor-pane").evaluate(
        """pane => {
            const toolbar = pane.querySelector('.ai-toolbar').getBoundingClientRect();
            const editor = pane.querySelector('.markdown-editor').getBoundingClientRect();
            return {
                paneHeight: pane.getBoundingClientRect().height,
                toolbarHeight: toolbar.height,
                toolbarBottom: toolbar.bottom,
                editorTop: editor.top,
                editorHeight: editor.height,
            };
        }"""
    )


def assert_compact_toolbar_and_visible_editor(layout):
    assert 36 <= layout["toolbarHeight"] <= 48, "AI 工具栏不应被网格拉伸"
    assert abs(layout["editorTop"] - layout["toolbarBottom"]) <= 2, "正文编辑框应紧接在 AI 工具栏下方"
    assert layout["editorHeight"] >= 250, "正文编辑框应占据编辑面板的剩余空间"


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        articles = playwright.request.new_context().get(f"{BASE_URL}/api/articles").json()
        assert articles, "测试前至少需要一篇文章"
        article_url = f"{BASE_URL}/articles/{articles[0]['id']}"
        for width, height in ((933, 802), (1440, 900)):
            page = browser.new_page(viewport={"width": width, "height": height})
            page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
            page.goto(article_url)
            page.wait_for_load_state("networkidle")
            expect(page.locator(".markdown-editor")).to_be_visible()

            visible_preview = inspect_layout(page)
            print(f"{width}x{height} preview: {visible_preview}")
            assert_compact_toolbar_and_visible_editor(visible_preview)

            page.get_by_role("button", name="隐藏预览").click()
            expect(page.locator(".editor-workspace")).to_have_class("editor-workspace preview-hidden")
            hidden_preview = inspect_layout(page)
            print(f"{width}x{height} full editor: {hidden_preview}")
            assert_compact_toolbar_and_visible_editor(hidden_preview)

            page.screenshot(path=SCREENSHOTS / f"editor-layout-{width}x{height}.png", full_page=False)
            page.close()
        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("EDITOR LAYOUT E2E PASS")


if __name__ == "__main__":
    run()
