import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOT = ROOT / "tests" / "screenshots" / "trends-tech.png"
SOCIAL_SCREENSHOT = ROOT / "tests" / "screenshots" / "trends-social.png"
X_EMBED_SCREENSHOT = ROOT / "tests" / "screenshots" / "trends-x-embed.png"


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        page.route(
            "https://platform.x.com/widgets.js",
            lambda route: route.fulfill(
                status=200,
                content_type="application/javascript",
                body="window.twttr={widgets:{load:function(root){root.setAttribute('data-test-widget-loaded','true');return Promise.resolve();}}};",
            ),
        )
        page.goto("http://127.0.0.1:8787/trends")
        page.wait_for_load_state("networkidle")

        expect(page.get_by_text("大众热点", exact=True)).to_be_visible()
        expect(page.get_by_text("科技媒体", exact=True)).to_be_visible()
        expect(page.get_by_text("科技社交", exact=True)).to_be_visible()
        for platform in ("36氪", "少数派", "IT之家", "爱范儿", "钛媒体"):
            expect(page.get_by_role("tab", name=platform, exact=True)).to_be_visible()

        page.get_by_role("tab", name="36氪", exact=True).click()
        expect(page.get_by_text("36氪 · 最新科技资讯", exact=True)).to_be_visible(timeout=15_000)
        expect(page.get_by_text(re.compile(r"(LIVE RSS|OFFLINE FALLBACK) · \d+ 条"))).to_be_visible()
        expect(page.locator(".trend-card").first).to_be_visible()
        page.screenshot(path=SCREENSHOT, full_page=True)

        page.get_by_role("tab", name="X 免费浏览", exact=True).click()
        expect(page.get_by_text("X 免费浏览 · 官方嵌入时间线", exact=True)).to_be_visible()
        expect(page.get_by_text("OFFICIAL EMBED · 3 个账号", exact=True)).to_be_visible()
        expect(page.locator(".x-timeline-shell")).to_have_attribute("data-status", "ready")
        expect(page.locator("a.twitter-timeline")).to_have_attribute("href", "https://x.com/OpenAI")
        page.get_by_role("button", name=re.compile(r"Anthropic.*@AnthropicAI"), exact=False).click()
        expect(page.locator("a.twitter-timeline")).to_have_attribute("href", "https://x.com/AnthropicAI")
        page.screenshot(path=X_EMBED_SCREENSHOT, full_page=True)

        page.get_by_role("tab", name="社交关注", exact=True).click()
        expect(page.get_by_text("社交关注 · 大 V 与 AI 官号动态", exact=True)).to_be_visible(timeout=45_000)
        expect(page.get_by_text(re.compile(r"LIVE SOCIAL · \d+ 条"))).to_be_visible()
        expect(page.locator(".social-trend-card").first).to_be_visible()
        expect(page.locator(".trend-author").first).to_be_visible()
        page.screenshot(path=SOCIAL_SCREENSHOT, full_page=True)

        page.locator(".social-trend-card").first.get_by_role("button", name=re.compile("带原文创作")).click()
        page.wait_for_url(re.compile(r"/studio\?.*brief="))
        expect(page.get_by_label("核心主题")).not_to_have_value("")
        expect(page.get_by_label(re.compile("补充要求"))).to_have_value(re.compile("原始链接"))

        page.set_viewport_size({"width": 390, "height": 760})
        page.goto("http://127.0.0.1:8787/trends")
        page.reload()
        page.wait_for_load_state("networkidle")
        expect(page.get_by_role("tab", name="钛媒体", exact=True)).to_be_visible()
        expect(page.locator(".trend-platform-groups")).to_be_visible()
        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("TECH/SOCIAL TRENDS E2E PASS: feeds, free X embed switching, social authors, studio handoff")


if __name__ == "__main__":
    run()
