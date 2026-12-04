"""
Piezas de interfaz que NO dependen de WebView2:
- Selector de archivos nativo de Windows (comdlg32), usable desde cualquier hilo.
- Ventana de aplicacion con Brave / Edge / Chrome en modo --app (sin barra de direcciones),
  que se usa si la ventana de WebView2 falla en el PC.
"""
import ctypes
import os
import shutil
import subprocess
import sys

IS_WIN = os.name == "nt"


# ------------------------------------------------------------ selector de archivos
def open_file(title, filters):
    """filters: [("Programas", "*.exe"), ("Todos los archivos", "*.*")]  ->  ruta o None"""
    if not IS_WIN:
        return None
    from ctypes import wintypes as w

    class OPENFILENAMEW(ctypes.Structure):
        _fields_ = [("lStructSize", w.DWORD), ("hwndOwner", w.HWND), ("hInstance", w.HINSTANCE),
                    ("lpstrFilter", w.LPCWSTR), ("lpstrCustomFilter", w.LPWSTR), ("nMaxCustFilter", w.DWORD),
                    ("nFilterIndex", w.DWORD), ("lpstrFile", w.LPWSTR), ("nMaxFile", w.DWORD),
                    ("lpstrFileTitle", w.LPWSTR), ("nMaxFileTitle", w.DWORD), ("lpstrInitialDir", w.LPCWSTR),
                    ("lpstrTitle", w.LPCWSTR), ("Flags", w.DWORD), ("nFileOffset", w.WORD),
                    ("nFileExtension", w.WORD), ("lpstrDefExt", w.LPCWSTR), ("lCustData", w.LPARAM),
                    ("lpfnHook", ctypes.c_void_p), ("lpTemplateName", w.LPCWSTR), ("pvReserved", ctypes.c_void_p),
                    ("dwReserved", w.DWORD), ("FlagsEx", w.DWORD)]

    try:
        ctypes.windll.ole32.CoInitialize(None)
    except Exception:
        pass
    flt = "".join(f"{name} ({pat})\0{pat}\0" for name, pat in filters) + "\0"
    buf = ctypes.create_unicode_buffer(2048)
    ofn = OPENFILENAMEW()
    ofn.lStructSize = ctypes.sizeof(OPENFILENAMEW)
    ofn.hwndOwner = ctypes.windll.user32.GetForegroundWindow()
    ofn.lpstrFilter = flt
    ofn.nFilterIndex = 1
    ofn.lpstrFile = ctypes.cast(buf, w.LPWSTR)
    ofn.nMaxFile = len(buf)
    ofn.lpstrTitle = title
    ofn.Flags = 0x00080000 | 0x00001000 | 0x00000800 | 0x00000008  # EXPLORER | FILEMUSTEXIST | PATHMUSTEXIST | NOCHANGEDIR
    if ctypes.windll.comdlg32.GetOpenFileNameW(ctypes.byref(ofn)):
        return buf.value or None
    return None


# ------------------------------------------------------------ navegador en modo app
def find_browser():
    if IS_WIN:
        pf = [os.environ.get(k, "") for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
        rel = [r"BraveSoftware\Brave-Browser\Application\brave.exe",
               r"Microsoft\Edge\Application\msedge.exe",
               r"Google\Chrome\Application\chrome.exe"]
        for r in rel:
            for base in pf:
                p = os.path.join(base, r)
                if base and os.path.isfile(p):
                    return p
        return None
    for n in ("brave-browser", "brave", "microsoft-edge", "google-chrome", "chromium", "chromium-browser"):
        p = shutil.which(n)
        if p:
            return p
    return None


def open_app_window(url, profile_dir, width=1440, height=880, x=None, y=None):
    """Abre la URL como ventana de aplicacion. Devuelve el proceso (o None).
    Usa un perfil propio para que la ventana sea un proceso aparte que termina al cerrarla."""
    exe = find_browser()
    if not exe:
        if IS_WIN:
            os.startfile(url)
        else:
            subprocess.Popen(["xdg-open", url])
        return None
    os.makedirs(profile_dir, exist_ok=True)
    args = [exe, f"--app={url}", f"--user-data-dir={profile_dir}", f"--window-size={width},{height}",
            "--no-first-run", "--no-default-browser-check", "--disable-extensions",
            # lo minimo: sin sincronizar, sin actualizar componentes, sin procesos de mas
            "--disable-background-networking", "--disable-sync", "--disable-component-update",
            "--disable-default-apps", "--disable-features=Translate,MediaRouter,OptimizationHints,BraveRewards",
            "--renderer-process-limit=1", "--metrics-recording-only"]
    if x is not None and y is not None:
        args.append(f"--window-position={x},{y}")
    return subprocess.Popen(args)


def self_command():
    """Como volver a lanzar esta misma app (exe o script)."""
    if getattr(sys, "frozen", False):
        return [sys.executable]
    return [sys.executable, os.path.abspath(os.path.join(os.path.dirname(__file__), "fpsgames.py"))]


def kill_tree(pid):
    try:
        import psutil
        p = psutil.Process(pid)
        procs = [p] + p.children(recursive=True)
        for c in procs:
            try:
                c.kill()
            except psutil.Error:
                pass
        psutil.wait_procs(procs, timeout=3)
    except Exception:
        pass


def focus_window(title_start):
    """Trae al frente la ventana cuyo titulo empieza con title_start."""
    if not IS_WIN:
        return
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cb(hwnd, _):
        n = user32.GetWindowTextLengthW(hwnd)
        if n and user32.IsWindowVisible(hwnd):
            buf = ctypes.create_unicode_buffer(n + 1)
            user32.GetWindowTextW(hwnd, buf, n + 1)
            if buf.value.startswith(title_start):
                found.append(hwnd)
        return True

    user32.EnumWindows(cb, 0)
    for h in found[:1]:
        user32.ShowWindow(h, 9)            # SW_RESTORE
        user32.SetForegroundWindow(h)
