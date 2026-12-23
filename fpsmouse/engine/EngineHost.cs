// Programa del motor de FPSmouse: mismo protocolo que engine.ps1, pero sin PowerShell
// (menos memoria y arranque instantáneo). Se compila junto con FpsEngine.cs.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Security.Principal;
using System.Text;

public static class EngineHost
{
    static string S(Dictionary<string, object> c, string k) { object v; return c.TryGetValue(k, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : ""; }
    static int I(Dictionary<string, object> c, string k) { object v; if (!c.TryGetValue(k, out v) || v == null) return 0; try { return Convert.ToInt32(Convert.ToDouble(v, CultureInfo.InvariantCulture)); } catch { return 0; } }
    static double D(Dictionary<string, object> c, string k) { object v; if (!c.TryGetValue(k, out v) || v == null) return 0; try { return Convert.ToDouble(v, CultureInfo.InvariantCulture); } catch { return 0; } }
    static bool B(Dictionary<string, object> c, string k) { object v; return c.TryGetValue(k, out v) && v is bool && (bool)v; }

    // Lector JSON mínimo para objetos planos: {"clave": "texto" | número | true | false | null}
    static Dictionary<string, object> ParseFlat(string s)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        int i = 0;
        Skip(s, ref i); Expect(s, ref i, '{');
        Skip(s, ref i);
        if (i < s.Length && s[i] == '}') return d;
        while (i < s.Length)
        {
            Skip(s, ref i);
            string key = Str(s, ref i);
            Skip(s, ref i); Expect(s, ref i, ':'); Skip(s, ref i);
            object val;
            char ch = s[i];
            if (ch == '"') val = Str(s, ref i);
            else if (s.Substring(i).StartsWith("true")) { val = true; i += 4; }
            else if (s.Substring(i).StartsWith("false")) { val = false; i += 5; }
            else if (s.Substring(i).StartsWith("null")) { val = null; i += 4; }
            else
            {
                int st = i;
                while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
                val = double.Parse(s.Substring(st, i - st), CultureInfo.InvariantCulture);
            }
            d[key] = val;
            Skip(s, ref i);
            if (i < s.Length && s[i] == ',') { i++; continue; }
            Expect(s, ref i, '}');
            break;
        }
        return d;
    }
    static void Skip(string s, ref int i) { while (i < s.Length && char.IsWhiteSpace(s[i])) i++; }
    static void Expect(string s, ref int i, char c) { if (i >= s.Length || s[i] != c) throw new FormatException("JSON inválido"); i++; }
    static string Str(string s, ref int i)
    {
        Expect(s, ref i, '"');
        StringBuilder b = new StringBuilder();
        while (i < s.Length && s[i] != '"')
        {
            char c = s[i++];
            if (c == '\\' && i < s.Length)
            {
                char e = s[i++];
                switch (e)
                {
                    case 'n': b.Append('\n'); break; case 'r': b.Append('\r'); break; case 't': b.Append('\t'); break;
                    case 'b': b.Append('\b'); break; case 'f': b.Append('\f'); break;
                    case 'u': b.Append((char)Convert.ToInt32(s.Substring(i, 4), 16)); i += 4; break;
                    default: b.Append(e); break;
                }
            }
            else b.Append(c);
        }
        Expect(s, ref i, '"');
        return b.ToString();
    }

    public static int Main()
    {
        try { Console.InputEncoding = new UTF8Encoding(false); Console.OutputEncoding = new UTF8Encoding(false); } catch { }
        bool admin = false;
        try { admin = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); } catch { }
        FpsEngine.Start(admin);
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            if (line.Trim().Length == 0) continue;
            try
            {
                Dictionary<string, object> c = ParseFlat(line);
                string cmd = S(c, "cmd");
                if (cmd == "quit") break;
                switch (cmd)
                {
                    case "bind": FpsEngine.Bind(S(c, "id"), I(c, "btn"), S(c, "kind"), B(c, "block"), I(c, "out"), D(c, "cps"), S(c, "steps"), S(c, "mode"), I(c, "speed")); break;
                    case "clear": FpsEngine.ClearBindings(); break;
                    case "auto": FpsEngine.Auto(B(c, "on"), I(c, "btn"), D(c, "cps"), I(c, "limit"), I(c, "hold")); break;
                    case "run": FpsEngine.Run(S(c, "id"), S(c, "steps"), I(c, "repeat")); break;
                    case "stoprun": FpsEngine.StopRun(S(c, "id")); break;
                    case "type": FpsEngine.TypeText(S(c, "text")); break;
                    case "sens": FpsEngine.SetSensitivity(I(c, "speed"), B(c, "precision"), I(c, "scroll"), I(c, "dbl"), B(c, "persist")); break;
                    case "getsens": FpsEngine.GetSensitivity(); break;
                    case "debounce": FpsEngine.SetDebounce(I(c, "l"), I(c, "r"), I(c, "m")); break;
                    case "dpistages": FpsEngine.SetDpiStages(S(c, "speeds"), I(c, "active")); break;
                    case "setcursors": FpsEngine.SetCursors(S(c, "map"), S(c, "scheme"), I(c, "size")); break;
                    case "getcursors": FpsEngine.GetCursors(); break;
                    case "record": FpsEngine.Record(B(c, "on")); break;
                    case "cursor": FpsEngine.ReportCursor(); break;
                    case "stopall": FpsEngine.StopAll(); break;
                    case "ping": FpsEngine.Emit("pong"); break;
                    default: FpsEngine.Emit("err comando desconocido " + cmd); break;
                }
            }
            catch (Exception ex)
            {
                FpsEngine.Emit("err " + ex.Message.Replace("\r", " ").Replace("\n", " "));
            }
        }
        FpsEngine.Shutdown();
        return 0;
    }
}
