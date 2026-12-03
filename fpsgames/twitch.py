"""
Chat de Twitch en solo lectura, sin iniciar sesion: se conecta como invitado
("justinfan") al chat IRC publico de Twitch con solo el nombre del canal.
"""
import random
import re
import socket
import threading
import time
from collections import deque

HOST, PORT = "irc.chat.twitch.tv", 6667


def _unescape(v):
    return (v.replace(r"\s", " ").replace(r"\:", ";").replace(r"\\", "\\")
             .replace(r"\r", "").replace(r"\n", ""))


class TwitchChat:
    def __init__(self, max_msgs=40):
        self.msgs = deque(maxlen=max_msgs)
        self.channel = None
        self.status = "apagado"     # apagado | conectando | conectado | error
        self._stop = threading.Event()
        self._thread = None

    def start(self, channel):
        channel = re.sub(r"^.*twitch\.tv/", "", (channel or "").strip()).strip("/# ").lower()
        if not re.fullmatch(r"[a-z0-9_]{3,25}", channel or ""):
            self.status = "error"
            return False
        if channel == self.channel and self._thread and self._thread.is_alive():
            return True
        self.stop()
        self.channel = channel
        self.msgs.clear()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, args=(channel, self._stop), daemon=True)
        self._thread.start()
        return True

    def stop(self):
        self._stop.set()
        self.channel = None
        self.status = "apagado"

    def _run(self, channel, stop):
        while not stop.is_set():
            self.status = "conectando"
            try:
                sock = socket.create_connection((HOST, PORT), timeout=15)
                sock.settimeout(300)
                nick = f"justinfan{random.randint(10000, 99999)}"
                sock.sendall(b"CAP REQ :twitch.tv/tags twitch.tv/commands\r\n")
                sock.sendall(f"PASS SCHMOOPIIE\r\nNICK {nick}\r\nJOIN #{channel}\r\n".encode())
                self.status = "conectado"
                buf = b""
                while not stop.is_set():
                    data = sock.recv(4096)
                    if not data:
                        break
                    buf += data
                    while b"\r\n" in buf:
                        line, buf = buf.split(b"\r\n", 1)
                        self._handle(sock, line.decode("utf-8", "ignore"))
                sock.close()
            except OSError:
                self.status = "error"
            if not stop.is_set():
                time.sleep(5)

    def _handle(self, sock, line):
        if line.startswith("PING"):
            sock.sendall(line.replace("PING", "PONG", 1).encode() + b"\r\n")
            return
        tags = {}
        if line.startswith("@"):
            raw, line = line[1:].split(" ", 1)
            for kv in raw.split(";"):
                k, _, v = kv.partition("=")
                tags[k] = _unescape(v)
        m = re.match(r":(\w+)!\S+ PRIVMSG #\w+ :(.*)", line)
        if not m:
            if " CLEARCHAT " in line or " CLEARMSG " in line:
                target = tags.get("target-msg-id")
                if target:
                    self.msgs = deque((x for x in self.msgs if x["id"] != target), maxlen=self.msgs.maxlen)
            return
        text = m.group(2)
        if text.startswith("\x01ACTION "):
            text = text[8:].rstrip("\x01")
        self.msgs.append({
            "id": tags.get("id", ""),
            "name": tags.get("display-name") or m.group(1),
            "color": tags.get("color") or "#b9a3ff",
            "text": text[:300],
            "t": time.time(),
        })

    def recent(self, n=8, max_age=90):
        now = time.time()
        return [m for m in list(self.msgs)[-n:] if now - m["t"] <= max_age]
