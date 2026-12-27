import base64
import concurrent.futures as cf
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import traceback
from pathlib import Path as P

import websocket
from selenium import webdriver as W
from selenium.webdriver.chrome.service import Service as C
from selenium.webdriver.firefox.service import Service as F

url = "https://akkez.github.io/imgur-fixer/media-tests/"


def run(key):
    ws = None
    d = None
    ff = key.startswith("f")
    folder = P("pairs") / key
    folder.mkdir(parents=True, exist_ok=True)

    def save(n, v):
        (folder / (n + ".json")).write_text(json.dumps(v, ensure_ascii=False, indent=1))

    def snap(n):
        data = (
            d.get_full_page_screenshot_as_png()
            if ff
            else base64.b64decode(
                d.execute_cdp_cmd(
                    "Page.captureScreenshot",
                    {
                        "captureBeyondViewport": True,
                        "clip": dict(
                            x=0,
                            y=0,
                            width=js("return innerWidth"),
                            height=js("return document.documentElement.scrollHeight"),
                            scale=1,
                        ),
                    },
                )["data"]
            )
        )
        (folder / (n + ".png")).write_bytes(data)

    try:
        print("start", key, flush=True)
        if ff:
            o = W.FirefoxOptions()
            o.add_argument("-headless")
            o.add_argument("--remote-allow-system-access")
            o.enable_bidi = True
            o.set_preference("extensions.postDownloadThirdPartyPrompt", False)
            o.set_preference("network.proxy.type", 0)
            if os.getenv("FIREFOX_BINARY"):
                o.binary_location = os.environ["FIREFOX_BINARY"]
            d = W.Firefox(
                options=o,
                service=F(
                    os.getenv("GECKODRIVER"),
                    env=dict(os.environ, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS="1"),
                ),
            )
        else:
            o = W.ChromeOptions()
            if os.getenv("CHROME_BINARY"):
                o.binary_location = os.environ["CHROME_BINARY"]
            else:
                o.browser_version = "156.0.8078.4"
            for a in [
                "headless=new",
                "no-proxy-server",
                "enable-unsafe-extension-debugging",
                "remote-debugging-pipe",
                "extension-install-auto-confirm-for-tests=accept",
            ]:
                o.add_argument("--" + a)
            o.add_experimental_option("excludeSwitches", ["disable-extensions"])
            o.enable_webextensions = True
            o.enable_bidi = True
            d = W.Chrome(options=o, service=C(os.getenv("CHROMEDRIVER")))
        js = d.execute_script
        d.set_page_load_timeout(10)
        d.set_script_timeout(5)
        d.set_window_size(1300, 940)
        net = []
        ws = websocket.create_connection(
            d.capabilities["webSocketUrl"], suppress_origin=True
        )
        ws.send(
            json.dumps(
                dict(
                    id=1,
                    method="session.subscribe",
                    params=dict(
                        events=["network.responseStarted", "network.fetchError"]
                    ),
                )
            )
        )

        def read():
            try:
                while True:
                    x = json.loads(ws.recv())
                    p = x.get("params", {})
                    r = p.get("response", {})
                    if "request" in p:
                        net.append(
                            [
                                p["request"]["url"][:500],
                                r.get("status", p.get("errorText")),
                                r.get("mimeType"),
                                p.get("context"),
                            ]
                        )
            except Exception:
                pass

        threading.Thread(target=read, daemon=True).start()
        home = d.current_window_handle
        info = [d.capabilities["browserVersion"]]
        for k in [key.split("-")[0]]:
            if k in ["c0", "f0"]:
                continue
            m = json.loads(P(k + "/manifest.json").read_text("utf-8-sig"))
            pop = m.get("action", m.get("browser_action", {})).get("default_popup")
            if ff:
                eid = d.install_addon(str(P(k + ".xpi").resolve()), temporary=True)
                with d.context("chrome"):
                    uid = js(
                        'return JSON.parse(Services.prefs.getStringPref("extensions.webextensions.uuids"))[arguments[0]]',
                        eid,
                    )
                    if ("-all" in key or "-site" in key) and k in ["f25", "f26", "f12"]:
                        js(
                            'const {ExtensionPermissions}=ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");return ExtensionPermissions.add(arguments[0],{permissions:[],origins:[arguments[1]]},WebExtensionPolicy.getByID(arguments[0]).extension)',
                            eid,
                            "*://akkez.github.io/*" if "-site" in key else "*://*/*",
                        )
                root = "moz-extension://" + uid + "/"
            else:
                path = P(k).resolve()
                if ("-site" in key or "-all" in key) and k in ["c25", "c26"]:
                    path = P(tempfile.mkdtemp()) / k
                    shutil.copytree(k, path, ignore=shutil.ignore_patterns("_metadata"))
                    testmanifest = json.loads((path / "manifest.json").read_text())
                    testmanifest.pop("optional_host_permissions")
                    testmanifest["host_permissions"].append(
                        "*://akkez.github.io/*" if "-site" in key else "*://*/*"
                    )
                    (path / "manifest.json").write_text(json.dumps(testmanifest))
                eid = d.install_web_extension(str(path)).id
                root = "chrome-extension://" + eid + "/"
                if path != P(k).resolve():
                    time.sleep(1)
                    d.switch_to.new_window("tab")
                    d.get(root + pop)
                    shutil.copyfile(P(k) / "manifest.json", path / "manifest.json")
                    if d.install_web_extension(str(path)).id != eid:
                        raise RuntimeError("Extension ID changed")
                    time.sleep(2)
            info.append([k, eid])
            save("info", info)
            time.sleep(1)
            d.switch_to.window(home)
            if pop:
                d.get(root + pop.lstrip("/"))
                time.sleep(0.6)
                if not ff and path != P(k).resolve():
                    print(
                        key,
                        js(
                            "return chrome.runtime.getManifest().optional_host_permissions"
                        ),
                        js("return chrome.permissions.getAll()"),
                        flush=True,
                    )
                info.append(
                    js("return (globalThis.browser||chrome).permissions.getAll()")
                )
                save("info", info)
                d.set_window_size(450, 850)
                time.sleep(0.3)
                snap(k)
                d.set_window_size(1300, 940)
        save("info", info)
        for h in d.window_handles:
            if h != home:
                d.switch_to.window(h)
                d.close()
        d.switch_to.window(home)
        top = folder
        for stage in ["cold", "refresh"]:
            folder = top / stage
            folder.mkdir(exist_ok=True)
            net.clear()
            try:
                if stage == "cold":
                    d.get(url)
                else:
                    d.refresh()
            except Exception as err:
                print(key, str(err)[:90], flush=True)
            time.sleep(2)
            save(
                "dom",
                js(
                    "return [document.querySelectorAll('article').length,document.querySelectorAll('a').length,[...document.scripts].map(s=>s.src),document.querySelectorAll('iframe').length]"
                ),
            )
            links = js(
                'return [...document.querySelectorAll(".links a")].map(a=>a.href)'
            )
            for y in range(0, js("return document.body.scrollHeight"), 600):
                js("scrollTo(0,arguments[0])", y)
                time.sleep(0.27)
            js("scrollTo(0,0)")
            for i in range(27):
                if i >= 5 and not js(
                    'return !!document.querySelector("[data-state=pending]")'
                ):
                    break
                time.sleep(1)
            data = js(
                """return [...document.querySelectorAll("figure")].map(f=>{let l=f.querySelector("small"),a=f.querySelector("img,video"),b=f.querySelector(".frame");return [l.dataset.state,l.innerText,l.title,a?.currentSrc||b.style.backgroundImage,a?.naturalWidth||a?.videoWidth||0,a?.naturalHeight||a?.videoHeight||0,f.parentNode.querySelector("a")?.href]})"""
            )
            text = js("return document.body.innerText")
            (folder / "text.txt").write_text(text)
            if len(data) != 39:
                raise RuntimeError("Expected 39 tests")
            save("media", data)
            save("network", net)
            snap("board")
            print(
                key,
                len(data),
                sum(x[0] == "loaded" for x in data),
                len(net),
                flush=True,
            )
        folder = top
        if "quick" in sys.argv:
            return
        pages = []
        for j, u in enumerate(links):
            try:
                d.set_page_load_timeout(6)
                try:
                    d.get(u)
                except Exception:
                    pass
                time.sleep(1.6)
                pages.append(
                    [
                        u,
                        d.current_url,
                        d.title,
                        js("return document.body?.innerText.slice(0,300)"),
                        js(
                            "return [...document.images].filter(i=>i.naturalWidth>100&&!(i.naturalWidth===336&&i.naturalHeight===478)).length"
                        ),
                        js('return document.querySelectorAll("video").length'),
                    ]
                )
                if j in [5, 9]:
                    d.save_screenshot(str(folder / (str(j) + ".png")))
            except Exception as e:
                pages.append([u, "", str(e)[:100], "", 0, 0])
            save("pages", pages)
        save("traffic", net)
    except Exception:
        print(key, traceback.format_exc().split("Stacktrace")[0][-650:], flush=True)
    finally:
        if ws:
            ws.close()
        if d:
            d.quit()
        if (
            "path" in locals()
            and path != P(k).resolve()
            and path.parent.parent == P(tempfile.gettempdir())
        ):
            shutil.rmtree(path.parent)


if __name__ == "__main__":
    with cf.ThreadPoolExecutor(3) as pool:
        list(pool.map(run, [k for k in sys.argv[1:] if k != "quick"]))
