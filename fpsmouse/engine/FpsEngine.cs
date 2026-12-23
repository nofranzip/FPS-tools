// FpsEngine: motor de entrada para el apartado CHEATS.
// - Envía clics, teclas y movimientos reales con SendInput.
// - Detecta botones físicos (medio, laterales) con un hook de bajo nivel (WH_MOUSE_LL).
// - Ignora los eventos inyectados para no crear bucles.
// Compatible con C# 5 (PowerShell 5.1 / .NET Framework).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class FpsEngine
{
    // ---------- Win32 ----------
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)]
    struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public INPUTUNION u; }
    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int x; public int y; }
    [StructLayout(LayoutKind.Sequential)]
    struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }

    delegate IntPtr LowLevelProc(int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int idHook, LowLevelProc fn, IntPtr hMod, uint threadId);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hhk);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint threadId, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SpiPtr(uint action, uint param, IntPtr pv, uint winIni);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SpiRef(uint action, uint param, ref int pv, uint winIni);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SpiArr(uint action, uint param, int[] pv, uint winIni);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);

    const int WH_MOUSE_LL = 14;
    const uint LLMHF_INJECTED = 0x1;
    static readonly IntPtr TAG = new IntPtr(0x46505331); // "FPS1"

    // Botones: 0=L 1=R 2=M 3=X1 4=X2
    static uint DownFlag(int b) { switch (b) { case 0: return 0x0002; case 1: return 0x0008; case 2: return 0x0020; default: return 0x0080; } }
    static uint UpFlag(int b) { switch (b) { case 0: return 0x0004; case 1: return 0x0010; case 2: return 0x0040; default: return 0x0100; } }

    // ---------- Salida de eventos ----------
    static readonly object outLock = new object();
    public static void Emit(string line)
    {
        lock (outLock)
        {
            Console.Out.WriteLine(line);
            Console.Out.Flush();
        }
    }

    // ---------- Inyección ----------
    static int inputSize = Marshal.SizeOf(typeof(INPUT));

    static void SendMouse(uint flags, uint data, int dx, int dy)
    {
        INPUT i = new INPUT();
        i.type = 0;
        i.u.mi.dx = dx; i.u.mi.dy = dy;
        i.u.mi.mouseData = data;
        i.u.mi.dwFlags = flags;
        i.u.mi.dwExtraInfo = TAG;
        SendInput(1, new INPUT[] { i }, inputSize);
    }

    static void MouseButton(int b, bool down)
    {
        uint data = b >= 3 ? (uint)(b - 2) : 0u;
        SendMouse(down ? DownFlag(b) : UpFlag(b), data, 0, 0);
    }

    static void Click(int b, int holdMs)
    {
        MouseButton(b, true);
        if (holdMs > 0) Thread.Sleep(holdMs);
        MouseButton(b, false);
    }

    static bool IsExtended(int vk)
    {
        return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0xA3 || vk == 0xA5 || vk == 0x6F || vk == 0x90;
    }

    static void Key(int vk, bool down)
    {
        INPUT i = new INPUT();
        i.type = 1;
        i.u.ki.wVk = (ushort)vk;
        i.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
        uint flags = 0x0008; // SCANCODE: mejor compatibilidad con juegos
        if (i.u.ki.wScan == 0) flags = 0; // sin scancode: usar VK
        if (IsExtended(vk)) flags |= 0x0001;
        if (!down) flags |= 0x0002;
        i.u.ki.dwFlags = flags;
        i.u.ki.dwExtraInfo = TAG;
        SendInput(1, new INPUT[] { i }, inputSize);
    }

    public static void TypeText(string text)
    {
        if (string.IsNullOrEmpty(text)) return;
        ThreadPool.QueueUserWorkItem(delegate
        {
            foreach (char ch in text)
            {
                if (ch == '\r') continue;
                if (ch == '\n') { Key(0x0D, true); Key(0x0D, false); Thread.Sleep(8); continue; }
                INPUT d = new INPUT(); d.type = 1; d.u.ki.wScan = ch; d.u.ki.dwFlags = 0x0004; d.u.ki.dwExtraInfo = TAG;
                INPUT u = new INPUT(); u.type = 1; u.u.ki.wScan = ch; u.u.ki.dwFlags = 0x0004 | 0x0002; u.u.ki.dwExtraInfo = TAG;
                SendInput(2, new INPUT[] { d, u }, inputSize);
                Thread.Sleep(6);
            }
        });
    }

    // ---------- Pasos de macro / secuencia ----------
    // Formato: tokens separados por ';'
    //   c:B  clic      dc:B doble clic   d:B bajar   u:B soltar     (B = 0..4)
    //   w:MS esperar   k:VK tecla        kd:VK  ku:VK
    //   m:DX,DY  mover relativo          p:X,Y,MS  mover a posición (suave)
    class Step { public string op; public int a; public int b; public int c; }

    static List<Step> Parse(string steps)
    {
        List<Step> list = new List<Step>();
        if (string.IsNullOrEmpty(steps)) return list;
        foreach (string raw in steps.Split(';'))
        {
            string tok = raw.Trim();
            if (tok.Length == 0) continue;
            int colon = tok.IndexOf(':');
            if (colon < 0) continue;
            Step s = new Step();
            s.op = tok.Substring(0, colon);
            string[] parts = tok.Substring(colon + 1).Split(',');
            int v;
            if (parts.Length > 0 && int.TryParse(parts[0], out v)) s.a = v;
            if (parts.Length > 1 && int.TryParse(parts[1], out v)) s.b = v;
            if (parts.Length > 2 && int.TryParse(parts[2], out v)) s.c = v;
            list.Add(s);
        }
        return list;
    }

    class CancelToken { public volatile bool cancel; }

    static bool SleepCancel(int ms, CancelToken t)
    {
        Stopwatch sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < ms)
        {
            if (t.cancel) return false;
            long left = ms - sw.ElapsedMilliseconds;
            Thread.Sleep((int)Math.Max(1, Math.Min(10, left)));
        }
        return !t.cancel;
    }

    static bool Exec(List<Step> steps, CancelToken t)
    {
        foreach (Step s in steps)
        {
            if (t.cancel) return false;
            switch (s.op)
            {
                case "c": Click(Clamp(s.a, 0, 4), 8); break;
                case "dc": Click(Clamp(s.a, 0, 4), 8); Thread.Sleep(30); Click(Clamp(s.a, 0, 4), 8); break;
                case "d": MouseButton(Clamp(s.a, 0, 4), true); break;
                case "u": MouseButton(Clamp(s.a, 0, 4), false); break;
                case "w": if (!SleepCancel(Clamp(s.a, 0, 600000), t)) return false; break;
                case "k": Key(s.a, true); Thread.Sleep(10); Key(s.a, false); break;
                case "kd": Key(s.a, true); break;
                case "ku": Key(s.a, false); break;
                case "m": SendMouse(0x0001, 0, s.a, s.b); break;
                case "p": if (!SmoothMove(s.a, s.b, Clamp(s.c, 0, 10000), t)) return false; break;
            }
        }
        return true;
    }

    static bool SmoothMove(int x, int y, int ms, CancelToken t)
    {
        POINT start;
        GetCursorPos(out start);
        if (ms <= 0) { SetCursorPos(x, y); return true; }
        Stopwatch sw = Stopwatch.StartNew();
        while (true)
        {
            if (t.cancel) return false;
            double k = Math.Min(1.0, sw.Elapsed.TotalMilliseconds / ms);
            double e = k < 0.5 ? 2 * k * k : 1 - Math.Pow(-2 * k + 2, 2) / 2; // ease in-out
            SetCursorPos((int)Math.Round(start.x + (x - start.x) * e), (int)Math.Round(start.y + (y - start.y) * e));
            if (k >= 1.0) return true;
            Thread.Sleep(4);
        }
    }

    static int Clamp(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }

    static int timerUsers = 0;
    static readonly object timerLock = new object();
    static void HiResTimer(bool on)
    {
        lock (timerLock)
        {
            if (on) { if (timerUsers++ == 0) timeBeginPeriod(1); }
            else if (timerUsers > 0) { if (--timerUsers == 0) timeEndPeriod(1); }
        }
    }

    // ---------- Ejecuciones con id (secuencias, macros por tecla) ----------
    static readonly Dictionary<string, CancelToken> runs = new Dictionary<string, CancelToken>();

    public static void Run(string id, string steps, int repeat)
    {
        List<Step> parsed = Parse(steps);
        if (parsed.Count == 0) { Emit("err " + id + " sin pasos"); return; }
        CancelToken t = new CancelToken();
        lock (runs)
        {
            if (runs.ContainsKey(id)) return; // ya está corriendo
            runs[id] = t;
        }
        Thread th = new Thread(delegate ()
        {
            HiResTimer(true);
            Emit("run " + id + " 1");
            try
            {
                int n = 0;
                while (!t.cancel && (repeat <= 0 || n < repeat))
                {
                    if (!Exec(parsed, t)) break;
                    n++;
                    if (repeat <= 0) Thread.Sleep(1);
                }
            }
            catch (Exception ex) { Emit("err " + id + " " + ex.Message); }
            finally
            {
                lock (runs) { runs.Remove(id); }
                HiResTimer(false);
                Emit("run " + id + " 0");
            }
        });
        th.IsBackground = true;
        th.Start();
    }

    public static void StopRun(string id)
    {
        lock (runs)
        {
            CancelToken t;
            if (runs.TryGetValue(id, out t)) t.cancel = true;
        }
    }

    // ---------- Auto clicker ----------
    static CancelToken autoToken = null;

    public static void Auto(bool on, int btn, double cps, int limit, int hold)
    {
        if (autoToken != null) { autoToken.cancel = true; autoToken = null; }
        if (!on) { Emit("auto 0"); return; }
        cps = Math.Max(0.5, Math.Min(100, cps));
        btn = Clamp(btn, 0, 2);
        CancelToken t = new CancelToken();
        autoToken = t;
        Thread th = new Thread(delegate ()
        {
            HiResTimer(true);
            Emit("auto 1");
            double interval = 1000.0 / cps;
            int holdMs = Clamp(hold > 0 ? hold : 8, 1, Math.Max(1, (int)(interval / 2)));
            Stopwatch sw = Stopwatch.StartNew();
            long n = 0;
            while (!t.cancel)
            {
                Click(btn, holdMs);
                n++;
                if (limit > 0 && n >= limit) break;
                double next = n * interval;
                while (!t.cancel)
                {
                    double left = next - sw.Elapsed.TotalMilliseconds;
                    if (left <= 0) break;
                    Thread.Sleep(left > 2 ? (int)(left - 1) : 0);
                }
            }
            if (autoToken == t) autoToken = null;
            HiResTimer(false);
                Emit("auto 0");
        });
        th.IsBackground = true;
        th.Priority = ThreadPriority.AboveNormal;
        th.Start();
    }

    // ---------- Sensibilidad ----------
    static int savedSpeed = -1;

    [DllImport("user32.dll")] static extern uint GetDoubleClickTime();

    public static void SetSensitivity(int speed, bool precision, int scroll, int dbl, bool persist)
    {
        uint ini = persist ? 3u : 0u;
        SpiPtr(0x71, 0, new IntPtr(Clamp(speed, 1, 20)), ini);
        int[] acc = precision ? new int[] { 6, 10, 1 } : new int[] { 0, 0, 0 };
        SpiArr(0x04, 0, acc, ini);
        if (scroll > 0) SpiPtr(0x69, (uint)Clamp(scroll, 1, 100), IntPtr.Zero, ini);
        if (dbl > 0) SpiPtr(0x20, (uint)Clamp(dbl, 200, 900), IntPtr.Zero, ini);
        GetSensitivity();
    }

    public static void GetSensitivity()
    {
        int speed = 0;
        SpiRef(0x70, 0, ref speed, 0);
        int[] acc = new int[3];
        SpiArr(0x03, 0, acc, 0);
        int lines = 0;
        SpiRef(0x68, 0, ref lines, 0);
        Emit("sens " + speed + " " + (acc[2] != 0 ? 1 : 0) + " " + lines + " " + GetDoubleClickTime());
    }

    static void SniperOn(int speed)
    {
        int cur = 0;
        SpiRef(0x70, 0, ref cur, 0);
        if (savedSpeed < 0) savedSpeed = cur;
        SpiPtr(0x71, 0, new IntPtr(Clamp(speed, 1, 20)), 0);
        Emit("sniper 1");
    }

    static void SniperOff()
    {
        if (savedSpeed > 0) SpiPtr(0x71, 0, new IntPtr(savedSpeed), 0);
        savedSpeed = -1;
        Emit("sniper 0");
    }

    // ---------- Asignaciones a botones físicos ----------
    class Binding
    {
        public string id; public int btn; public string kind; public bool block;
        public int outBtn; public double cps; public List<Step> steps; public string mode; public int speed;
        public volatile bool held;
        public CancelToken token;
    }

    static readonly Dictionary<int, Binding> binds = new Dictionary<int, Binding>();

    public static void Bind(string id, int btn, string kind, bool block, int outBtn, double cps, string steps, string mode, int speed)
    {
        if (btn < 2 || btn > 4) { Emit("err " + id + " boton no permitido"); return; }
        Binding b = new Binding();
        b.id = id; b.btn = btn; b.kind = kind; b.block = block; b.outBtn = Clamp(outBtn, 0, 2);
        b.cps = Math.Max(1, Math.Min(50, cps)); b.steps = Parse(steps); b.mode = mode ?? "once"; b.speed = speed;
        lock (binds)
        {
            Binding old;
            if (binds.TryGetValue(btn, out old)) StopBinding(old);
            binds[btn] = b;
        }
        Emit("bound " + id + " " + btn);
    }

    public static void ClearBindings()
    {
        lock (binds)
        {
            foreach (Binding b in binds.Values) StopBinding(b);
            binds.Clear();
        }
        Emit("cleared");
    }

    static void StopBinding(Binding b)
    {
        b.held = false;
        if (b.token != null) b.token.cancel = true;
        if (b.kind == "sniper" && savedSpeed > 0) SniperOff();
    }

    static void OnButton(Binding b, bool down)
    {
        if (b.kind == "rapid")
        {
            b.held = down;
            if (down && (b.token == null || b.token.cancel))
            {
                CancelToken t = new CancelToken();
                b.token = t;
                Thread th = new Thread(delegate ()
                {
                    HiResTimer(true);
                    Emit("run " + b.id + " 1");
                    double interval = 1000.0 / b.cps;
                    int hold = Clamp((int)(interval / 3), 1, 12);
                    Stopwatch sw = Stopwatch.StartNew();
                    long n = 0;
                    while (b.held && !t.cancel)
                    {
                        Click(b.outBtn, hold);
                        n++;
                        double next = n * interval;
                        while (b.held && !t.cancel)
                        {
                            double left = next - sw.Elapsed.TotalMilliseconds;
                            if (left <= 0) break;
                            Thread.Sleep(left > 2 ? (int)(left - 1) : 0);
                        }
                    }
                    t.cancel = true;
                    HiResTimer(false);
                    Emit("run " + b.id + " 0");
                });
                th.IsBackground = true;
                th.Priority = ThreadPriority.AboveNormal;
                th.Start();
            }
        }
        else if (b.kind == "dpi")
        {
            // mode: next | up | down
            if (down) { string m = b.mode; ThreadPool.QueueUserWorkItem(delegate { DpiStep(m == "up" ? 1 : m == "down" ? -1 : 0); }); }
        }
        else if (b.kind == "sniper")
        {
            int sp = b.speed;
            if (down) ThreadPool.QueueUserWorkItem(delegate { SniperOn(sp); });
            else ThreadPool.QueueUserWorkItem(delegate { SniperOff(); });
        }
        else if (b.kind == "macro")
        {
            if (b.mode == "held")
            {
                b.held = down;
                if (down && (b.token == null || b.token.cancel)) StartMacro(b, true);
                else if (!down && b.token != null) b.token.cancel = true;
            }
            else if (b.mode == "toggle")
            {
                if (!down) return;
                if (b.token != null && !b.token.cancel) b.token.cancel = true;
                else StartMacro(b, true);
            }
            else // once
            {
                if (down && (b.token == null || b.token.cancel)) StartMacro(b, false);
            }
        }
    }

    static void StartMacro(Binding b, bool loop)
    {
        CancelToken t = new CancelToken();
        b.token = t;
        Thread th = new Thread(delegate ()
        {
            HiResTimer(true);
            Emit("run " + b.id + " 1");
            try
            {
                do
                {
                    if (!Exec(b.steps, t)) break;
                    if (b.mode == "held" && !b.held) break;
                    Thread.Sleep(1);
                } while (loop && !t.cancel && (b.mode != "held" || b.held));
            }
            catch (Exception ex) { Emit("err " + b.id + " " + ex.Message); }
            t.cancel = true;
            HiResTimer(false);
            Emit("run " + b.id + " 0");
        });
        th.IsBackground = true;
        th.Start();
    }

    // ---------- Grabación de macros ----------
    static volatile bool recording = false;
    static Stopwatch recClock = new Stopwatch();
    static readonly HashSet<uint> keysDown = new HashSet<uint>();

    public static void Record(bool on)
    {
        keysDown.Clear();
        recording = on;
        if (on) recClock.Restart();
        Emit("recording " + (on ? 1 : 0));
    }

    static LowLevelProc kbProc = KeyboardCallback;
    static IntPtr kbHandle = IntPtr.Zero;

    static IntPtr KeyboardCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (!recording) return CallNextHookEx(kbHandle, nCode, wParam, lParam);
        if (nCode >= 0)
        {
            KBDLLHOOKSTRUCT k = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            if ((k.flags & 0x10) == 0) // ignorar inyectadas
            {
                int msg = wParam.ToInt32();
                bool down = msg == 0x0100 || msg == 0x0104;
                bool up = msg == 0x0101 || msg == 0x0105;
                // ignorar autorepetición
                if (down && !keysDown.Add(k.vkCode)) { }
                else if (down || up)
                {
                    if (up) keysDown.Remove(k.vkCode);
                    Emit("rec k " + k.vkCode + " " + (down ? 1 : 0) + " " + recClock.ElapsedMilliseconds);
                }
            }
        }
        return CallNextHookEx(kbHandle, nCode, wParam, lParam);
    }

    // ---------- Contador de clics ----------
    // 0..4 = clics físicos por botón, 5 = clics enviados por FPSmouse
    static readonly long[] clickCounts = new long[6];
    static long lastEmitted = -1;

    static void CounterLoop()
    {
        while (true)
        {
            Thread.Sleep(500);
            long sum = 0;
            for (int i = 0; i < 6; i++) sum += Interlocked.Read(ref clickCounts[i]);
            if (sum != lastEmitted)
            {
                lastEmitted = sum;
                Emit("clicks " + clickCounts[0] + " " + clickCounts[1] + " " + clickCounts[2] + " " + clickCounts[3] + " " + clickCounts[4] + " " + clickCounts[5]);
            }
        }
    }

    // ---------- Modo universal: sensibilidad de clic por software ----------
    // Ignora un segundo "bajar" que llega demasiado pronto después de soltar (rebote del switch).
    static readonly int[] debounceMs = new int[3];
    static readonly long[] lastUp = new long[3];
    static readonly bool[] swallowUp = new bool[3];
    static readonly Stopwatch clock = Stopwatch.StartNew();
    static long debounceBlocked = 0;

    public static void SetDebounce(int left, int right, int middle)
    {
        debounceMs[0] = Clamp(left, 0, 200); debounceMs[1] = Clamp(right, 0, 200); debounceMs[2] = Clamp(middle, 0, 200);
        Emit("debounce " + debounceMs[0] + " " + debounceMs[1] + " " + debounceMs[2]);
    }

    // Devuelve true si el evento debe bloquearse
    static bool Debounce(int b, bool down)
    {
        if (b < 0 || b > 2 || debounceMs[b] <= 0) return false;
        long now = clock.ElapsedMilliseconds;
        if (down)
        {
            if (now - lastUp[b] < debounceMs[b]) { swallowUp[b] = true; Interlocked.Increment(ref debounceBlocked); Emit("bounce " + b + " " + debounceBlocked); return true; }
            return false;
        }
        if (swallowUp[b]) { swallowUp[b] = false; return true; }
        lastUp[b] = now;
        return false;
    }

    // ---------- Modo universal: DPI virtual (niveles de velocidad de Windows) ----------
    static int[] dpiSpeeds = new int[0];
    static int dpiIndex = 0;

    public static void SetDpiStages(string speeds, int active)
    {
        List<int> list = new List<int>();
        foreach (string p in (speeds ?? "").Split(','))
        {
            int v; if (int.TryParse(p.Trim(), out v)) list.Add(Clamp(v, 1, 20));
        }
        dpiSpeeds = list.ToArray();
        dpiIndex = dpiSpeeds.Length == 0 ? 0 : Clamp(active, 0, dpiSpeeds.Length - 1);
        if (dpiSpeeds.Length > 0) { SpiPtr(0x71, 0, new IntPtr(dpiSpeeds[dpiIndex]), 0); Emit("dpistage " + dpiIndex); }
    }

    static void DpiStep(int dir)
    {
        if (dpiSpeeds.Length == 0) return;
        if (dir == 0) dpiIndex = (dpiIndex + 1) % dpiSpeeds.Length;
        else dpiIndex = Clamp(dpiIndex + dir, 0, dpiSpeeds.Length - 1);
        SpiPtr(0x71, 0, new IntPtr(dpiSpeeds[dpiIndex]), 0);
        Emit("dpistage " + dpiIndex);
    }

    // ---------- Punteros de Windows ----------
    static readonly string[] CursorRoles = { "Arrow", "Help", "AppStarting", "Wait", "Crosshair", "IBeam", "NWPen", "No", "SizeNS", "SizeWE", "SizeNWSE", "SizeNESW", "SizeAll", "UpArrow", "Hand" };

    // map: "Rol=ruta|Rol=ruta" en base64 UTF-8. Ruta vacía = puntero de Windows por defecto.
    public static void SetCursors(string map64, string scheme, int baseSize)
    {
        string map = Encoding.UTF8.GetString(Convert.FromBase64String(map64 ?? ""));
        Dictionary<string, string> m = new Dictionary<string, string>();
        foreach (string part in map.Split('|'))
        {
            int eq = part.IndexOf('='); if (eq <= 0) continue;
            m[part.Substring(0, eq)] = part.Substring(eq + 1);
        }
        using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey("Control Panel\\Cursors"))
        {
            foreach (string role in CursorRoles)
            {
                string v; if (!m.TryGetValue(role, out v)) v = "";
                k.SetValue(role, v, Microsoft.Win32.RegistryValueKind.ExpandString);
            }
            k.SetValue("", scheme ?? "", Microsoft.Win32.RegistryValueKind.String);
            k.SetValue("Scheme Source", string.IsNullOrEmpty(scheme) ? 2 : 1, Microsoft.Win32.RegistryValueKind.DWord);
            if (baseSize >= 32 && baseSize <= 256) k.SetValue("CursorBaseSize", baseSize, Microsoft.Win32.RegistryValueKind.DWord);
        }
        SpiPtr(0x57, 0, IntPtr.Zero, 3); // SPI_SETCURSORS: recargar punteros
        Emit("cursorsset");
    }

    public static void GetCursors()
    {
        StringBuilder sb = new StringBuilder();
        using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey("Control Panel\\Cursors"))
        {
            if (k != null)
            {
                foreach (string role in CursorRoles)
                {
                    object v = k.GetValue(role, "", Microsoft.Win32.RegistryValueOptions.DoNotExpandEnvironmentNames);
                    sb.Append(role).Append('=').Append(Convert.ToString(v)).Append('|');
                }
                sb.Append("__scheme=").Append(Convert.ToString(k.GetValue("", ""))).Append('|');
                sb.Append("__size=").Append(Convert.ToString(k.GetValue("CursorBaseSize", 32)));
            }
        }
        Emit("cursors " + Convert.ToBase64String(Encoding.UTF8.GetBytes(sb.ToString())));
    }

    // ---------- Hook ----------
    static LowLevelProc hookProc = HookCallback; // referencia fija para el GC
    static IntPtr hookHandle = IntPtr.Zero;
    static uint hookThreadId = 0;

    static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        // Movimiento (0x200) y rueda (0x20A/0x20E) son casi todos los eventos: se dejan pasar sin
        // leer nada, para no añadir latencia ni CPU mientras juegas.
        int wmFast = wParam.ToInt32();
        if (wmFast == 0x0200 || wmFast == 0x020A || wmFast == 0x020E) return CallNextHookEx(hookHandle, nCode, wParam, lParam);
        if (nCode >= 0)
        {
            MSLLHOOKSTRUCT s = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
            int wm = wParam.ToInt32();
            if (wm == 0x0201 || wm == 0x0204 || wm == 0x0207 || wm == 0x020B)
            {
                if ((s.flags & LLMHF_INJECTED) != 0) { if (s.dwExtraInfo == TAG) Interlocked.Increment(ref clickCounts[5]); }
                else
                {
                    int ci = wm == 0x0201 ? 0 : wm == 0x0204 ? 1 : wm == 0x0207 ? 2 : (((s.mouseData >> 16) & 0xFFFF) == 1 ? 3 : 4);
                    Interlocked.Increment(ref clickCounts[ci]);
                }
            }
            if ((s.flags & LLMHF_INJECTED) == 0)
            {
                int msg = wParam.ToInt32();
                if (recording)
                {
                    int rb = -1; bool rd = false;
                    switch (msg)
                    {
                        case 0x0201: rb = 0; rd = true; break; case 0x0202: rb = 0; break;
                        case 0x0204: rb = 1; rd = true; break; case 0x0205: rb = 1; break;
                        case 0x0207: rb = 2; rd = true; break; case 0x0208: rb = 2; break;
                        case 0x020B: case 0x020C:
                            int xb = (int)((s.mouseData >> 16) & 0xFFFF);
                            rb = xb == 1 ? 3 : 4; rd = msg == 0x020B; break;
                    }
                    if (rb >= 0) Emit("rec m " + rb + " " + (rd ? 1 : 0) + " " + recClock.ElapsedMilliseconds + " " + s.pt.x + " " + s.pt.y);
                }
                int db = -1; bool dd = false;
                if (msg == 0x0201) { db = 0; dd = true; } else if (msg == 0x0202) { db = 0; }
                else if (msg == 0x0204) { db = 1; dd = true; } else if (msg == 0x0205) { db = 1; }
                else if (msg == 0x0207) { db = 2; dd = true; } else if (msg == 0x0208) { db = 2; }
                if (db >= 0 && Debounce(db, dd)) return new IntPtr(1);
                int btn = -1; bool down = false;
                if (msg == 0x0207) { btn = 2; down = true; }
                else if (msg == 0x0208) { btn = 2; }
                else if (msg == 0x020B || msg == 0x020C)
                {
                    int x = (int)((s.mouseData >> 16) & 0xFFFF);
                    btn = x == 1 ? 3 : (x == 2 ? 4 : -1);
                    down = msg == 0x020B;
                }
                if (btn >= 0)
                {
                    Binding b = null;
                    lock (binds) { binds.TryGetValue(btn, out b); }
                    if (b != null)
                    {
                        try { OnButton(b, down); } catch { }
                        if (b.block) return new IntPtr(1);
                    }
                }
            }
        }
        return CallNextHookEx(hookHandle, nCode, wParam, lParam);
    }

    public static void ReportCursor()
    {
        POINT p;
        GetCursorPos(out p);
        Emit("cursor " + p.x + " " + p.y);
    }

    public static void StopAll()
    {
        Auto(false, 0, 1, 0, 0);
        lock (runs) { foreach (CancelToken t in runs.Values) t.cancel = true; }
        lock (binds) { foreach (Binding b in binds.Values) { b.held = false; if (b.token != null) b.token.cancel = true; } }
        if (savedSpeed > 0) SniperOff();
        // Soltar botones por si quedó alguno presionado
        for (int i = 0; i <= 2; i++) MouseButton(i, false);
        Emit("stopped");
    }

    public static void Start(bool admin)
    {
        try { SetProcessDPIAware(); } catch { }
        ManualResetEvent ready = new ManualResetEvent(false);
        string hookError = null;
        Thread th = new Thread(delegate ()
        {
            hookThreadId = GetCurrentThreadId();
            hookHandle = SetWindowsHookEx(WH_MOUSE_LL, hookProc, GetModuleHandle("user32"), 0);
            kbHandle = SetWindowsHookEx(13, kbProc, GetModuleHandle("user32"), 0);
            if (hookHandle == IntPtr.Zero) hookError = "hook " + Marshal.GetLastWin32Error();
            ready.Set();
            MSG m;
            while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
            if (hookHandle != IntPtr.Zero) UnhookWindowsHookEx(hookHandle);
            if (kbHandle != IntPtr.Zero) UnhookWindowsHookEx(kbHandle);
        });
        th.IsBackground = true;
        th.Priority = ThreadPriority.Highest;
        th.Start();
        ready.WaitOne(3000);
        Thread ct = new Thread(CounterLoop);
        ct.IsBackground = true;
        ct.Start();
        int buttons = GetSystemMetrics(43);
        int swapped = GetSystemMetrics(23);
        Emit("ready buttons=" + buttons + " admin=" + (admin ? 1 : 0) + " hook=" + (hookError == null ? 1 : 0) + " swapped=" + swapped);
        if (hookError != null) Emit("err " + hookError);
    }

    public static void Shutdown()
    {
        try { StopAll(); } catch { }
        if (hookThreadId != 0) PostThreadMessage(hookThreadId, 0x0012, IntPtr.Zero, IntPtr.Zero);
        lock (timerLock) { if (timerUsers > 0) { timerUsers = 0; timeEndPeriod(1); } }
    }
}
