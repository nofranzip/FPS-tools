"""
Discord en FPSgames, sin tokens de usuario (nada que pueda hacer que te baneen):

1) Rich Presence: tus amigos ven "Jugando X · FPSgames". Usa pypresence y el ID de
   una app de Discord que creas gratis en https://discord.com/developers/applications
2) Amigos jugando: lee el widget publico de tu servidor de Discord
   (Ajustes del servidor > Widget > Habilitar widget). Muestra quien esta conectado y a que juega.
"""
import json
import threading
import time
import urllib.error
import urllib.request

UA = "FPSgames/1.0 (https://github.com/nofranzip/FPS-tools)"


class RichPresence:
    def __init__(self, get_settings):
        self.get_settings = get_settings
        self.status = "apagado"          # apagado | sin_id | sin_discord | conectado
        self.activity = None             # (nombre_juego, inicio)
        self._rpc = None
        self._client = None
        self._sent = None
        threading.Thread(target=self._loop, daemon=True).start()

    def set_game(self, name):
        self.activity = (name, int(time.time())) if name else None

    def _close(self):
        try:
            if self._rpc:
                self._rpc.close()
        except Exception:
            pass
        self._rpc = self._client = self._sent = None

    def _loop(self):
        while True:
            s = self.get_settings()
            cid = str(s.get("discord_app_id") or "").strip()
            if not s.get("discord_rpc"):
                self.status = "apagado"
                self._close()
            elif not cid.isdigit():
                self.status = "sin_id"
                self._close()
            else:
                try:
                    if self._rpc is None or self._client != cid:
                        self._close()
                        from pypresence import Presence
                        rpc = Presence(cid)
                        rpc.connect()
                        self._rpc, self._client = rpc, cid
                    if self.activity != self._sent:
                        if self.activity:
                            name, start = self.activity
                            self._rpc.update(details=f"Jugando {name}"[:128], state="desde FPSgames", start=start,
                                             large_image="logo", large_text="FPSgames")
                        else:
                            self._rpc.clear()
                        self._sent = self.activity
                    self.status = "conectado"
                except Exception:
                    self.status = "sin_discord"
                    self._close()
            time.sleep(15 if self.status != "conectado" else 5)


class ServerWidget:
    def __init__(self):
        self._cache = {}

    def fetch(self, server_id):
        server_id = str(server_id or "").strip()
        if not server_id.isdigit():
            return None
        hit = self._cache.get(server_id)
        if hit and time.time() - hit[0] < 60:
            return hit[1]
        url = f"https://discord.com/api/guilds/{server_id}/widget.json"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=10) as r:
                d = json.load(r)
            data = {"server": d.get("name"), "online": d.get("presence_count", 0), "error": None,
                    "members": [{"name": m.get("username", "?"), "avatar": m.get("avatar_url"),
                                 "status": m.get("status", "online"),
                                 "game": (m.get("game") or {}).get("name")} for m in d.get("members", [])]}
        except urllib.error.HTTPError as e:
            data = {"server": None, "online": 0, "members": [],
                    "error": "El widget del servidor está desactivado" if e.code == 403 else "Servidor no encontrado"}
        except Exception:
            data = {"server": None, "online": 0, "members": [], "error": "Sin conexión con Discord"}
        self._cache[server_id] = (time.time(), data)
        return data
