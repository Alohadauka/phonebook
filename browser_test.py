import os
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

tmp = tempfile.TemporaryDirectory()
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
url = f"http://127.0.0.1:{port}"
os.environ.update(
    HOST="127.0.0.1",
    PORT=str(port),
    ALLOWED_NETWORKS="127.0.0.0/8",
    DATABASE_URL="sqlite:///" + tmp.name + "/browser.db",
    SECURE_COOKIE="0",
    TLS_CERT="",
    TLS_KEY="",
)
python = str(
    Path(".venv") / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
)
password = secrets.token_urlsafe(20)
subprocess.run(
    [
        python,
        "-c",
        """from main import *
import sys
upgrade()
with engine.begin() as c:create(c,'test',Account(role='admin',login='tester',displayName='Тест',password=sys.stdin.read()))""",
    ],
    input=password,
    text=True,
    check=True,
)
server = subprocess.Popen([python, "main.py"], stdout=subprocess.DEVNULL)
try:
    for _ in range(70):
        try:
            urllib.request.urlopen(url)
            break
        except OSError:
            time.sleep(0.15)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path="/usr/bin/chromium"
            if Path("/usr/bin/chromium").exists()
            else None,
            args=["--no-sandbox"],
        )
        errors = []

        def page(w):
            p = browser.new_page(viewport={"width": w, "height": 800})
            p.set_default_timeout(4000)
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on(
                "console",
                lambda msg: errors.append(msg.text) if msg.type == "error" else None,
            )
            p.goto(url)
            p.wait_for_selector(".login-card")
            return p

        def click(text):
            p.get_by_role("button", name=text, exact=True).first.click()

        def nav(text):
            p.locator("nav").get_by_text(text, exact=True).click()

        def check():
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), p.url
            assert not errors, errors

        p = page(1380)
        click("Вход")
        p.fill("input[name=login]", "tester")
        p.fill("input[name=password]", password)
        click("Войти")
        for text in ["Воинские части", "Подразделения", "Отделы", "Права доступа"]:
            assert not p.locator("nav").get_by_text(text, exact=True).count()
        nav("Настройки")
        click("Воинские части")
        p.fill(".inline-form input", "Часть")
        click("Добавить часть")
        p.wait_for_selector("tbody tr")
        click("Подразделения")
        p.fill(".inline-form input", "Подразделение")
        click("Добавить подразделение")
        p.wait_for_selector("tbody tr")
        click("Отделы")
        p.fill("form input", "Отдел один")
        click("Добавить отдел")
        p.wait_for_selector("article b")
        p.set_viewport_size({"width": 360, "height": 800})
        for name in ["Воинские части", "Подразделения", "Отделы"]:
            click(name)
            check()
        p.set_viewport_size({"width": 1380, "height": 800})
        nav("Добавить пользователя")

        def field(label, kind="input"):
            return p.locator(".field").filter(has_text=label).locator(kind).first

        field("Фамилия").fill("Александровский")
        field("Имя").fill("Антон")
        field("Должность").fill("Главный специалист по работе с подразделениями")
        for label in ["Воинское звание", "Отдел", "Воинская часть", "Подразделение"]:
            field(label, "select").select_option(index=1)
        field("Городской").fill("+7 (495) 150-11-10")
        click("Сохранить пользователя")
        p.wait_for_selector(".contacts")
        p.locator(".filters input").fill("74951501110")
        p.locator(".filters select[aria-label=Отдел]").select_option(index=1)
        click("Просмотр")
        p.wait_for_selector("[role=dialog]")
        p.keyboard.press("Escape")
        click("Редактировать")
        field("Имя").fill("Сергей")
        click("Сохранить пользователя")
        p.get_by_text("Александровский Сергей", exact=True).first.wait_for()
        assert p.locator(".filters select[aria-label=Отдел]").input_value()
        check()
        admin = p
        p = page(360)
        click("Регистрация")
        p.fill("input[name=displayName]", "Иван")
        p.fill("input[name=login]", "user2")
        p.fill("input[name=password]", password)
        p.fill("input[name=repeat]", password)
        click("Зарегистрироваться")
        p.get_by_text("Ожидает одобрения", exact=True).wait_for()
        check()
        member = p
        p = admin
        nav("Настройки")
        p.locator(".settings-tabs").get_by_text("Права доступа").click()
        p.locator(".pending-badge").wait_for()
        p.once("dialog", lambda d: d.accept())
        p.get_by_label("Роль user2").select_option("viewer")
        p.get_by_text("Роль изменена").wait_for()
        p = member
        p.wait_for_selector(".app", timeout=14000)
        check()
        p.locator(".search-large input").fill("алекСАНДР")
        p.wait_for_selector(".result-row")
        click("Открыть в справочнике")
        p.wait_for_selector(".contacts")
        check()
        assert not p.locator('button[title="Удалить"]').count()
        click("Просмотр")
        p.wait_for_selector(".modal")
        check()
        p.keyboard.press("Escape")
        click("Очистить поиск")
        click("Копировать")
        p.wait_for_selector(".toast")
        p = admin
        click("Общие")
        p.wait_for_selector("a[download]")
        with p.expect_download() as dl:
            p.locator('a[href="/api/export/xlsx"]').click()
        filename = Path(tmp.name) / "employees.xlsx"
        dl.value.save_as(filename)
        p.locator('input[accept=".xlsx,.csv"]').set_input_files(filename)
        p.locator(".preview").get_by_text("Без изменений").wait_for()
        click("Применить импорт")
        modal = p.get_by_role("dialog", name="Подтверждение импорта")
        modal.get_by_text("Подтвердить импорт").click()
        p.get_by_text("Импорт завершён").wait_for()
        before = p.request.get(url + "/api/data").json()
        csv_file = Path(tmp.name) / "forced.csv"
        csv_file.write_bytes(
            p.request.get(url + "/api/export/csv")
            .body()
            .replace(";Часть;".encode(), b";97638;")
        )
        p.locator('input[accept=".xlsx,.csv"]').set_input_files(csv_file)
        p.locator(".preview").get_by_text("Обновление").wait_for()
        click("Принудительный импорт")
        modal.get_by_text("97638", exact=True).wait_for()
        p.set_viewport_size({"width": 360, "height": 660})
        check()
        assert modal.evaluate("(el)=>el.scrollWidth<=el.clientWidth")
        modal.get_by_text("Отмена").click()
        assert p.request.get(url + "/api/data").json() == before
        click("Принудительный импорт")
        p.keyboard.press("Escape")
        modal.wait_for(state="hidden")
        assert p.request.get(url + "/api/data").json() == before
        click("Принудительный импорт")
        modal.get_by_text("Подтвердить импорт").click()
        p.locator(".preview").wait_for(state="hidden")
        after = p.request.get(url + "/api/data").json()["state"]
        assert any(
            i["name"] == "97638" and i["id"] == after["users"][0]["unitId"]
            for i in after["units"]
        )
        p.set_viewport_size({"width": 1380, "height": 800})
        click("Оформление сайта")
        p.locator(".font-options button").filter(has_text="Noto Serif").click()
        click("Применить ко всему сайту")
        p.get_by_text("Шрифт сайта сохранён").wait_for()
        assert "Noto Serif" in p.evaluate("getComputedStyle(document.body).fontFamily")
        assert p.evaluate(
            "async()=> (await document.fonts.load('15px \"Noto Serif Variable\"','Телефон')).length>0"
        )
        p.locator(".settings-tabs").get_by_text("Права доступа").click()
        p.once("dialog", lambda d: d.accept())
        p.get_by_label("Роль user2").select_option("editor")
        p.get_by_text("Роль изменена").wait_for()
        member.locator("nav").get_by_text("Добавить пользователя").wait_for(
            state="attached", timeout=14000
        )
        assert not member.locator("nav").get_by_text("Настройки").count()
        p.once("dialog", lambda d: d.accept())
        p.get_by_label("Роль user2").select_option("blocked")
        member.get_by_text("Нет доступа", exact=True).wait_for(timeout=14000)
        nav("История изменений")
        p.wait_for_selector(".plain-list li")
        nav("Настройки")
        click("Права доступа")
        p.wait_for_selector(".credentials")
        nav("Телефонный справочник")
        click("Удалить")
        p.locator(".modal .btn-danger").click()
        p.get_by_text("Ничего не найдено").wait_for()
        check()
        nav("Добавить пользователя")
        field("Фамилия").fill("Тестов")
        field("Имя").fill("Максим")
        field("Должность").fill("Администратор")
        field("Воинское звание", "select").select_option(index=1)
        assert not p.locator('option[value=":new"]').count()
        field("Воинская часть", "select").select_option(index=1)
        field("Подразделение", "select").select_option(index=1)
        field("Внутренний").fill("45-78")
        click("Сохранить пользователя")
        click("Сбросить фильтры")
        p.get_by_text("Тестов Максим", exact=True).wait_for()
        check()
        click("Выйти")
        p.get_by_role("button", name="Вход", exact=True).wait_for()
        print("Browser OK, no console errors", errors)
finally:
    server.terminate()
    server.wait()
