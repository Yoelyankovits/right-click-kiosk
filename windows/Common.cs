// Right Click Kiosk – shared code for the service and the agent (.NET Framework 4.8, built on the computer with csc.exe)
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace RightClick
{
    public static class Paths
    {
        public static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RightClickKiosk");
        public static readonly string ConfigFile = Path.Combine(Data, "config.json");     // written by the installer (admins only can change)
        public static readonly string Shared = Path.Combine(Data, "shared");               // agent + service can write
        public static readonly string StateFile = Path.Combine(Shared, "state.json");      // current session, survives a crash
        public static readonly string OfflineFile = Path.Combine(Shared, "offline.json");  // usage to send when the internet is back
        public static readonly string CacheFile = Path.Combine(Shared, "cache.json");      // last config from the server
        public static readonly string LogFile = Path.Combine(Shared, "activity.json");     // kashrus activity log, to send to the server
        public static readonly string LogDir = Path.Combine(Data, "logs");
        public static readonly string AppDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "RightClickKiosk");
    }

    public static class Json
    {
        static readonly JavaScriptSerializer S = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
        public static string Write(object o) { return S.Serialize(o); }
        public static Dictionary<string, object> Read(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return new Dictionary<string, object>();
            return S.Deserialize<Dictionary<string, object>>(s) ?? new Dictionary<string, object>();
        }
        public static Dictionary<string, object> ReadFile(string path)
        {
            try { return File.Exists(path) ? Read(File.ReadAllText(path, Encoding.UTF8)) : new Dictionary<string, object>(); }
            catch { return new Dictionary<string, object>(); }
        }
        public static void WriteFile(string path, object o)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, Write(o), Encoding.UTF8);
            if (File.Exists(path)) File.Replace(tmp, path, null); else File.Move(tmp, path);
        }
        // small helpers to read values out of parsed JSON
        public static string Str(this Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : null; }
        public static double Num(this Dictionary<string, object> d, string k, double def = 0) { object v; if (d == null || !d.TryGetValue(k, out v) || v == null) return def; try { return Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture); } catch { return def; } }
        public static bool Bool(this Dictionary<string, object> d, string k) { object v; if (d == null || !d.TryGetValue(k, out v) || v == null) return false; if (v is bool) return (bool)v; var s = Convert.ToString(v); return s == "1" || s.ToLower() == "true"; }
        public static Dictionary<string, object> Obj(this Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) ? v as Dictionary<string, object> : null; }
        public static object[] Arr(this Dictionary<string, object> d, string k) { object v; if (d != null && d.TryGetValue(k, out v)) { var a = v as object[]; if (a != null) return a; var l = v as System.Collections.ArrayList; if (l != null) return l.ToArray(); } return new object[0]; }
    }

    public static class Log
    {
        static readonly object L = new object();
        public static string Name = "kiosk";
        public static void Write(string msg)
        {
            try
            {
                lock (L)
                {
                    Directory.CreateDirectory(Paths.LogDir);
                    var f = Path.Combine(Paths.LogDir, Name + "-" + DateTime.Now.ToString("yyyy-MM-dd") + ".log");
                    File.AppendAllText(f, DateTime.Now.ToString("hh:mm:ss tt") + "  " + msg + Environment.NewLine);
                }
            }
            catch { }
        }
    }

    public class Config
    {
        public string Server, DeviceKey, KioskUser, EmergencyHash;
        public static Config Load()
        {
            var d = Json.ReadFile(Paths.ConfigFile);
            return new Config { Server = (d.Str("server") ?? "").TrimEnd('/'), DeviceKey = d.Str("device_key"), KioskUser = d.Str("kiosk_user") ?? "Kiosk", EmergencyHash = d.Str("emergency_hash") };
        }
    }

    public class ApiResult { public int Status; public Dictionary<string, object> Data; public bool Offline; public string Error { get { return Data != null ? Data.Str("error") : null; } } }

    public class Api
    {
        readonly Config cfg;
        public Api(Config c) { cfg = c; ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288; }
        public ApiResult Kiosk(string action, object body, int timeoutMs = 15000)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(cfg.Server + "/api/kiosk/" + action);
                req.Method = "POST"; req.ContentType = "application/json"; req.Timeout = timeoutMs; req.ReadWriteTimeout = timeoutMs;
                req.Headers["x-device-key"] = cfg.DeviceKey;
                var bytes = Encoding.UTF8.GetBytes(Json.Write(body ?? new Dictionary<string, object>()));
                using (var s = req.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
                using (var resp = (HttpWebResponse)req.GetResponse()) return Parse(resp);
            }
            catch (WebException we)
            {
                var r = we.Response as HttpWebResponse;
                if (r != null) using (r) return Parse(r);
                return new ApiResult { Status = 0, Offline = true, Data = new Dictionary<string, object> { { "error", "אן אינטערנעט" } } };
            }
            catch (Exception e)
            {
                Log.Write("api " + action + ": " + e.Message);
                return new ApiResult { Status = 0, Offline = true, Data = new Dictionary<string, object> { { "error", e.Message } } };
            }
        }
        static ApiResult Parse(HttpWebResponse r)
        {
            using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8))
            {
                var txt = sr.ReadToEnd();
                Dictionary<string, object> d;
                try { d = Json.Read(txt); } catch { d = new Dictionary<string, object> { { "error", "bad answer" } }; }
                return new ApiResult { Status = (int)r.StatusCode, Data = d };
            }
        }
        public static void SimpleGet(string url, int timeoutMs = 4000)
        {
            try { var req = (HttpWebRequest)WebRequest.Create(url); req.Timeout = timeoutMs; using (req.GetResponse()) { } }
            catch (Exception e) { Log.Write("get " + url + ": " + e.Message); }
        }
    }

    // passwords are stored as  salt:base64(PBKDF2-SHA256, 10000 rounds) – same as the server
    public static class Pw
    {
        public static string Hash(string pw, string salt = null)
        {
            if (salt == null) { var b = new byte[8]; using (var r = RandomNumberGenerator.Create()) r.GetBytes(b); salt = BitConverter.ToString(b).Replace("-", "").ToLower(); }
            using (var k = new Rfc2898DeriveBytes(Encoding.UTF8.GetBytes(pw ?? ""), Encoding.UTF8.GetBytes(salt), 10000, HashAlgorithmName.SHA256))
                return salt + ":" + Convert.ToBase64String(k.GetBytes(32));
        }
        public static bool Check(string pw, string stored)
        {
            if (string.IsNullOrEmpty(stored) || string.IsNullOrEmpty(pw)) return false;
            var i = stored.IndexOf(':'); if (i < 0) return false;
            return Hash(pw, stored.Substring(0, i)) == stored;
        }
    }

    // agent <-> service talk over a named pipe: one line request, one line answer (JSON)
    public static class Pipe
    {
        public const string Name = "RightClickKioskService";
        public static Dictionary<string, object> Ask(Dictionary<string, object> req, int timeoutMs = 5000)
        {
            try
            {
                using (var c = new NamedPipeClientStream(".", Name, PipeDirection.InOut))
                {
                    c.Connect(timeoutMs);
                    var w = new StreamWriter(c, new UTF8Encoding(false)) { AutoFlush = true };
                    var r = new StreamReader(c, Encoding.UTF8);
                    w.WriteLine(Json.Write(req));
                    return Json.Read(r.ReadLine());
                }
            }
            catch (Exception e) { return new Dictionary<string, object> { { "error", e.Message } }; }
        }
        public static Dictionary<string, object> Ask(string cmd, params object[] kv)
        {
            var d = new Dictionary<string, object> { { "cmd", cmd } };
            for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
            return Ask(d);
        }
    }
}
