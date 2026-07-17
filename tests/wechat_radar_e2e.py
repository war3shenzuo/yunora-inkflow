import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOT = ROOT / "tests" / "screenshots" / "wechat-radar.png"
SETTINGS_SCREENSHOT = ROOT / "tests" / "screenshots" / "wechat-radar-settings.png"
BASE_URL = os.environ.get("YUNORA_E2E_BASE_URL", "http://127.0.0.1:8787")


def run():
    console_errors = []
    wechat_page_requests = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        page.on("request", lambda request: wechat_page_requests.append(request.url) if request.url.startswith("https://mp.weixin.qq.com/") else None)
        config = page.request.get(f"{BASE_URL}/api/wechat-radar/config").json()
        for article in config["articles"]:
            page.request.delete(f"{BASE_URL}/api/wechat-radar/articles/{article['id']}")
        page.goto(f"{BASE_URL}/trends")
        page.wait_for_load_state("networkidle")

        expect(page.get_by_text("内容情报", exact=True)).to_be_visible()
        page.get_by_role("tab", name="公众号热文", exact=True).click()
        expect(page.get_by_text("零客户端抓取", exact=True)).to_be_visible()
        expect(page.get_by_text("还没有收录公众号文章", exact=True)).to_be_visible()

        page.get_by_role("button", name="前往系统设置", exact=True).click()
        page.wait_for_url(f"{BASE_URL}/settings#wechat-radar")
        expect(page.locator("#wechat-radar").get_by_text("公众号热文", exact=True)).to_be_visible()
        page.locator("#wechat-radar").get_by_role("button", name="收录与来源", exact=True).click()
        expect(page.get_by_role("dialog")).to_be_visible()
        page.get_by_role("dialog").get_by_role("button", name="RSS 来源", exact=True).click()
        for feed_name in ("36氪 · 文章资讯", "美团技术团队", "InfoQ 中文", "阮一峰的网络日志", "Solidot 奇客"):
            expect(page.get_by_role("dialog").locator("strong", has_text=feed_name)).to_be_visible()
        page.get_by_role("dialog").get_by_role("button", name="手动收录", exact=True).click()
        page.get_by_label("文章标题").fill("AI 内容团队正在重新设计工作流")
        page.get_by_label("公众号名称").fill("测试研究所")
        page.get_by_label("公众号原文链接").fill("https://mp.weixin.qq.com/s/ui-radar-test")
        page.get_by_label("摘要（可选）").fill("这是一段由编辑人工确认并填写的摘要。")
        page.get_by_role("button", name="收录文章", exact=True).click()
        expect(page.get_by_text("公众号文章已收录", exact=True)).to_be_visible()
        expect(page.get_by_role("dialog").get_by_text("AI 内容团队正在重新设计工作流", exact=True)).to_be_visible()
        page.screenshot(path=SETTINGS_SCREENSHOT, full_page=True)
        page.get_by_role("dialog").get_by_label("关闭", exact=True).click()

        page.get_by_role("link", name="热点雷达", exact=True).click()
        page.get_by_role("tab", name="公众号热文", exact=True).click()
        card = page.locator(".trend-card").filter(has_text="AI 内容团队正在重新设计工作流")
        expect(card).to_be_visible()
        expect(card.locator(".trend-author")).to_contain_text("人工收录")
        page.screenshot(path=SCREENSHOT, full_page=True)

        page.set_viewport_size({"width": 390, "height": 760})
        page.reload()
        page.wait_for_load_state("networkidle")
        page.get_by_role("tab", name="公众号热文", exact=True).click()
        expect(page.locator(".trend-card").filter(has_text="AI 内容团队正在重新设计工作流")).to_be_visible()
        browser.close()

    assert not wechat_page_requests, f"Unexpected WeChat page requests: {wechat_page_requests}"
    assert not console_errors, f"Browser console errors: {console_errors}"
    print("WECHAT RADAR E2E PASS: manual curation, responsive card, zero WeChat page requests")


if __name__ == "__main__":
    run()
