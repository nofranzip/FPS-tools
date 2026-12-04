import json, os, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
import effects, transitions
for e in effects.E: e["id"] = "concat.fps-" + e["id"][4:]
transitions.T = [("concat.fps-" + t[0][4:],) + t[1:] for t in transitions.T]

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../src/crates/concat-effects/packages")
GOT = {}
if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), "probes.json")):
    GOT = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "probes.json")))

HDR = "// SPDX-License-Identifier: AGPL-3.0-or-later\n// SPDX-FileCopyrightText: 2026 FPSedit\n// Generado por FPS-tools (gen/); cambia el generador, no este archivo.\n"

def q(s):
    return json.dumps(s, ensure_ascii=False)

def fl(v):
    return "[" + ", ".join(f"{x:.5g}" for x in v) + "]"

EFF_IN = [0.3, 0.2, 0.12, 1.0]
TR_IN, TR_TO, TR_P = [0.8, 0.5, 0.3, 1.0], [0.05, 0.15, 0.4, 1.0], 0.37

for d in os.listdir(ROOT):
    if d.startswith("concat.fps-"):
        shutil.rmtree(os.path.join(ROOT, d))

def probes_for(pid, items):
    out = []
    for name, extra in items:
        key = f"{pid}|{name}"
        exp = GOT.get(key, [0, 0, 0, 0])
        out.append(f'[[probe]]\nname = "{name}"\n{extra}expect = {fl(exp)}\n')
    return "\n".join(out)

n = 0
for i, e in enumerate(effects.E):
    folder = os.path.join(ROOT, e["id"])
    os.makedirs(folder)
    t = ["format = 2", "", "[effect]", f'id = "{e["id"]}"', f'name = {q(e["name"])}', f'kind = "{e["kind"]}"',
         f'category = "{e["category"]}"', f"order = {200 + i}"]
    if e["intensity"]:
        t.append(f'intensity = "{e["intensity"]}"')
    t.append(f'description = {q(e["desc"])}')
    for p in e["params"]:
        t += ["", "[[param]]", f'key = "{p["key"]}"', f'label = {q(p["label"])}', f'min = {p["min"]}',
              f'max = {p["max"]}', f'default = {p["default"]}', f'step = {p["step"]}', f'unit = {q(p["unit"])}']
    t += ["", "[wgsl]", 'entry = "effect.wgsl"']
    if e["space"] == "display":
        t.append('space = "display"')
    open(os.path.join(folder, "effect.toml"), "w").write("\n".join(t) + "\n")
    open(os.path.join(folder, "effect.wgsl"), "w").write(HDR + e["wgsl"].lstrip("\n"))
    items = [("default", f"input = {fl(EFF_IN)}\n")]
    if e["params"]:
        items += [("minimum", f'at = "min"\ninput = {fl(EFF_IN)}\n'), ("maximum", f'at = "max"\ninput = {fl(EFF_IN)}\n')]
    open(os.path.join(folder, "fixtures.toml"), "w").write(probes_for(e["id"], items))
    n += 1

for i, (pid, name, cat, xfade, desc, wgsl) in enumerate(transitions.T):
    folder = os.path.join(ROOT, pid)
    os.makedirs(folder)
    t = ["format = 2", "", "[effect]", f'id = "{pid}"', f"name = {q(name)}", 'kind = "transition"',
         f'category = "{cat}"', f"order = {200 + i}", f"description = {q(desc)}", "",
         "[transition]", 'fallback = "cross-fade"', f'xfade = "{xfade}"', 'entry = "effect.wgsl"']
    open(os.path.join(folder, "effect.toml"), "w").write("\n".join(t) + "\n")
    open(os.path.join(folder, "effect.wgsl"), "w").write(HDR + wgsl.lstrip("\n"))
    items = [("default", f"input = {fl(TR_IN)}\nto = {fl(TR_TO)}\nprogress = {TR_P}\n")]
    open(os.path.join(folder, "fixtures.toml"), "w").write(probes_for(pid, items))
    n += 1
print(n, "paquetes")
