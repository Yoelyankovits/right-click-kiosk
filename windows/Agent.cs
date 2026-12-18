// Right Click Kiosk – the program the customer sees (runs in the kiosk user's Windows session).
// Shows the lock screen / home screen (WebView2 with lock.html), counts minutes, works without internet,
// blocks Windows keys while locked, and asks the service (SYSTEM) for the things only it may do.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace RightClick
{
    static class AgentProgram
    {
        [STAThread]
        static void Main()
        {
            Log.Name = "agent";
            bool first; var m = new Mutex(true, "Global\\RightClickKioskAgent", out first);
            if (!first) return;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.ThreadException += (s, e) => Log.Write("ui error: " + e.Exception);
            AppDomain.CurrentDomain.UnhandledException += (s, e) => Log.Write("fatal: " + e.ExceptionObject);
            Application.Run(new Agent());
            GC.KeepAlive(m);
        }
    }

    class Agent : ApplicationContext
    {
        readonly Config cfg = Config.Load();
        readonly Api api;
        ScreenForm screen; MiniBar bar;
        readonly System.Windows.Forms.Timer tickT = new System.Windows.Forms.Timer { Interval = 60000 };
        readonly System.Windows.Forms.Timer pollT = new System.Windows.Forms.Timer { Interval = 2000 };
        readonly System.Windows.Forms.Timer guardT = new System.Windows.Forms.Timer { Interval = 300 };
        readonly System.Windows.Forms.Timer syncT = new System.Windows.Forms.Timer { Interval = 60000 };
        readonly System.Windows.Forms.Timer logT = new System.Windows.Forms.Timer { Interval = 15000 };
        readonly System.Windows.Forms.Timer hbT = new System.Windows.Forms.Timer { Interval = 3000 };
        bool watched = false;
        string mode = "locked";                       // locked / home / overlay / admin / off
        Dictionary<string, object> sess;              // the login answer from the server, kept up to date
        Dictionary<string, object> lastCfg = new Dictionary<string, object>();
        Dictionary<string, object> offSeg;            // minutes used while the internet is down
        DateTime idleWarnedAt = DateTime.MinValue;
        KeyHook hook;

        public Agent()
        {
            api = new Api(cfg);
            Directory.CreateDirectory(Paths.Shared);
            lastCfg = Json.ReadFile(Paths.CacheFile);
            screen = new ScreenForm(this);
            bar = new MiniBar(this);
            hook = new KeyHook(() => mode != "admin" && mode != "off");
            tickT.Tick += (s, e) => Tick();
            pollT.Tick += (s, e) => Poll();
            guardT.Tick += (s, e) => Guard();
            syncT.Tick += (s, e) => Task.Run(() => { SyncOffline(); FlushLog(); });
            logT.Tick += (s, e) => CaptureActivity();
            hbT.Tick += (s, e) => Task.Run(() => Heartbeat());
            pollT.Start(); guardT.Start(); syncT.Start(); logT.Start(); hbT.Start();
            SetMode("locked");
            screen.Show();
            if (lastCfg.Bool("disabled")) SetMode("off"); else Resume();
        }

        // ---------------- modes ----------------
        public void SetMode(string m)
        {
            mode = m;
            bool locked = m == "locked" || m == "overlay";
            Taskbar.Show(!locked);
            screen.Place(m);
            bar.Visible = m == "home" || m == "admin";
            if (m == "off") { Pipe.Ask("state", "state", "admin"); return; }
            bar.Admin = m == "admin";
            bar.Refresh(sess);
            Pipe.Ask("state", "state", m == "admin" ? "admin" : (sess != null ? "session" : "locked"), "session_id", sess != null ? sess.Str("session_id") : null, "offline", offSeg != null || (sess != null && (sess.Str("session_id") ?? "").StartsWith("off-")));
        }

        void Guard()
        {
            if (mode == "locked" || mode == "overlay")
            {
                Taskbar.Show(false);
                if (!screen.ContainsFocus) { screen.TopMost = true; screen.Activate(); }
            }
            if (sess != null) IdleCheck();
        }

        // ---------------- messages from the page ----------------
        public async Task<object> FromPage(string cmd, Dictionary<string, object> a)
        {
            switch (cmd)
            {
                case "config": return await Task.Run(() => GetConfig());
                case "identify":
                    {
                        var r = await Task.Run(() => api.Kiosk("identify", a));
                        if (r.Offline) { var c = Cred(a.Str("login")); if (c == null) throw new Exception("אן אינטערנעט קען מען זיך יעצט נישט אריינלאגן. פרוביר נאכאמאל אין א פאר מינוט."); return new Dictionary<string, object> { { "fname", c.Str("fname") } }; }
                        return Ok(r);
                    }
                case "login":
                    {
                        var r = await Task.Run(() => api.Kiosk("login", a));
                        if (r.Offline) return OfflineLogin(a.Str("login"), a.Str("password"));
                        var d = Ok(r);
                        if (!d.Bool("need_credit") && !d.Bool("multi_confirm") && !d.Bool("buy_only")) SaveCred(a.Str("login"), a.Str("password"), d);
                        return d;
                    }
                case "register": case "buy": case "set-filter": case "status": case "set-password":
                case "profile": case "reset-options": case "reset-send": case "reset-complete":
                case "chat-send": case "chat-list": case "support-request": case "support-reply":
                    return Ok(await Task.Run(() => api.Kiosk(cmd, a)));
                case "session-started": StartSession(a); return true;
                case "store-closed":
                    if (sess != null) { var st = await Task.Run(() => api.Kiosk("status", new Dictionary<string, object> { { "session_id", sess.Str("session_id") } }, 8000)); if (st.Status == 200) Merge(st.Data); GoHome(); }
                    return true;
                case "logout-cancelled": if (sess != null) GoHome(); return true;
                case "logout": await Task.Run(() => EndSessionWork("user", false)); return true;
                case "launch": Launch(a); return true;
                case "admin":
                    {
                        var action = a.Str("action");
                        var cmdName = action == "updates" ? "updates-now" : action;
                        var r = Pipe.Ask(cmdName, "code", a.Str("code"));
                        if (r.Str("error") != null) throw new Exception(r.Str("error"));
                        if (action == "unlock") { SetMode("admin"); }
                        return true;
                    }
            }
            throw new Exception("unknown " + cmd);
        }

        static Dictionary<string, object> Ok(ApiResult r)
        {
            if (r.Offline) throw new Exception("אן אינטערנעט. פרוביר נאכאמאל אין א פאר מינוט.");
            if (r.Status != 200) throw new Exception(r.Error ?? "טעות");
            return r.Data;
        }

        Dictionary<string, object> GetConfig()
        {
            var r = api.Kiosk("config", null);
            Dictionary<string, object> c;
            if (r.Status == 200) { c = r.Data; lastCfg = c; try { Json.WriteFile(Paths.CacheFile, c); } catch { } c["offline"] = false; }
            else { c = Json.ReadFile(Paths.CacheFile); c["offline"] = true; if (!c.ContainsKey("open")) c["open"] = true; }
            c.Remove("command");    // commands are handled by the service
            return c;
        }

        // ---------------- session ----------------
        void StartSession(Dictionary<string, object> r)
        {
            sess = r; offSeg = null;
            SaveState();
            var f = r.Obj("filter");
            if (f != null && f.Str("ip") != null) Task.Run(() => Pipe.Ask("setip", "ip", f.Str("ip")));
            SetMode("home");
            screen.Send("home", "data", sess);
            tickT.Stop(); tickT.Start();
            Log.Write("session start " + r.Str("session_id"));
        }

        void Tick()
        {
            if (sess == null) return;
            var sid = sess.Str("session_id");
            if (sid.StartsWith("off-") || offSeg != null)
            {
                // no internet: count here, try the server again
                if (!sid.StartsWith("off-")) { var r0 = api.Kiosk("status", new Dictionary<string, object> { { "session_id", sid } }, 5000); if (!r0.Offline) { FlushOffSeg(); if (r0.Status == 200) Merge(r0.Data); goto server; } }
                CountOffline(); return;
            }
            server:
            var r = api.Kiosk("tick", new Dictionary<string, object> { { "session_id", sid } });
            if (r.Offline) { StartOffSeg(); CountOffline(); return; }
            if (r.Status != 200) { Log.Write("tick " + r.Status + " " + r.Error); return; }
            if (r.Data.Bool("ended")) { EndSession(r.Data.Str("reason") ?? "no_credit", true); return; }
            Merge(r.Data);
        }
        void Merge(Dictionary<string, object> d)
        {
            // someone else just logged in to this same account on another computer: tell this one too
            var before = (int)sess.Num("computers", 1); var after = (int)d.Num("computers", before);
            if (after > before) bar.Warn("דיין אקאונט איז יעצט אריינגעלאגט אויף נאך א קאמפיוטער – די צייט גייט \u2066×" + after + "\u2069", 20);
            foreach (var kv in d) sess[kv.Key] = kv.Value; SaveState(); bar.Refresh(sess); if (mode == "home") screen.Send("home", "data", sess); }

        void StartOffSeg()
        {
            if (offSeg != null || sess == null) return;
            var client = sess.Obj("client");
            offSeg = new Dictionary<string, object> { { "uid", Guid.NewGuid().ToString("N") }, { "client_id", client != null ? client.Num("id") : 0 }, { "started_at", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss") }, { "minutes", 0 }, { "prints", new List<object>() } };
            Pipe.Ask("state", "state", "session", "session_id", sess.Str("session_id"), "offline", true);
            Log.Write("internet down, counting here");
        }
        void CountOffline()
        {
            if (offSeg == null) StartOffSeg();
            offSeg["minutes"] = (int)offSeg.Num("minutes") + 1;
            var client = sess.Obj("client");
            var ppm = sess.Num("price_per_min", lastCfg.Obj("kiosk") != null ? lastCfg.Obj("kiosk").Num("price_per_min", 1) : 1);
            var sub = sess.Obj("subscription");
            if (sub != null && sub.Str("minutes_left") == null) { }                                   // unlimited subscription
            else if (sub != null && sub.Num("minutes_left") > 0) sub["minutes_left"] = sub.Num("minutes_left") - 1;
            else if (client != null) client["credits"] = client.Num("credits") - ppm;
            sess["minutes_left"] = Math.Max(0, sess.Num("minutes_left") - 1);
            SaveState(); SaveOffSeg(); bar.Refresh(sess);
            if (mode == "home") screen.Send("home", "data", sess);
            if (client != null && client.Num("credits") <= 0 && (sub == null || (sub.Str("minutes_left") != null && sub.Num("minutes_left") <= 0))) EndSession("no_credit", false);
        }
        void SaveOffSeg()
        {
            // keep the running offline piece on disk too, so nothing is lost if the computer is switched off
            try { var st = Json.ReadFile(Paths.StateFile); st["offseg"] = offSeg; Json.WriteFile(Paths.StateFile, st); } catch { }
        }
        void FlushOffSeg()
        {
            if (offSeg == null) return;
            offSeg["ended_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss");
            AddOffline(offSeg); offSeg = null;
            Task.Run(() => SyncOffline());
            Pipe.Ask("state", "state", "session", "session_id", sess != null ? sess.Str("session_id") : null, "offline", false);
        }
        static readonly object offLock = new object();
        static void AddOffline(Dictionary<string, object> ev)
        {
            lock (offLock)
            {
                var off = Json.ReadFile(Paths.OfflineFile);
                var list = off.Arr("events").ToList(); list.Add(ev);
                Json.WriteFile(Paths.OfflineFile, new Dictionary<string, object> { { "events", list } });
            }
        }
        void SyncOffline()
        {
            object[] evs; lock (offLock) evs = Json.ReadFile(Paths.OfflineFile).Arr("events");
            if (evs.Length == 0) return;
            var r = api.Kiosk("sync", new Dictionary<string, object> { { "events", evs } });
            if (r.Status != 200) return;
            var done = new HashSet<string>(r.Data.Arr("done").Select(x => Convert.ToString(x)));
            lock (offLock)
            {
                var cur = Json.ReadFile(Paths.OfflineFile).Arr("events").Where(e => !done.Contains(((Dictionary<string, object>)e).Str("uid"))).ToArray();
                Json.WriteFile(Paths.OfflineFile, new Dictionary<string, object> { { "events", cur } });
            }
            Log.Write("synced " + done.Count + " offline events");
        }

        // ---------------- silent live view (kashrus) ----------------
        // every few seconds: say we're alive; if the משגיח is watching, send a picture of the screen.
        string shownSupportReq = "";
        void Heartbeat()
        {
            try
            {
                var body = new Dictionary<string, object>();
                if (watched && mode != "off") { var f = GrabScreen(); if (f != null) body["frame"] = f; }
                var r = api.Kiosk("heartbeat", body, 8000);
                if (r.Status != 200) return;
                watched = r.Data.Bool("watch") || r.Data.Bool("control");
                // the office is controlling: carry out the clicks/keys it sent
                if (r.Data.Bool("control")) foreach (var e in r.Data.Arr("input")) InjectInput(e as Dictionary<string, object>);
                // the office asked this customer for permission to connect
                var sreq = r.Data.Obj("support_request");
                if (sreq != null && sess != null)
                {
                    var rid = sreq.Str("id");
                    if (rid != shownSupportReq) { shownSupportReq = rid; screen.Send("support-request", "data", sreq); }
                }
                else if (sreq == null) shownSupportReq = "";
            }
            catch { }
        }
        // ---- inject the office's mouse/keyboard while it has control permission ----
        [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] static extern void mouse_event(uint f, uint dx, uint dy, uint data, UIntPtr extra);
        [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr extra);
        [DllImport("user32.dll")] static extern short VkKeyScan(char ch);
        void InjectInput(Dictionary<string, object> e)
        {
            if (e == null) return;
            try
            {
                var b = Screen.PrimaryScreen.Bounds;
                var t = e.Str("type");
                if (t == "move" || t == "click" || t == "rclick" || t == "dblclick")
                {
                    int x = b.Left + (int)(e.Num("x") * b.Width), y = b.Top + (int)(e.Num("y") * b.Height);
                    SetCursorPos(x, y);
                    if (t == "click" || t == "dblclick") { mouse_event(0x02, 0, 0, 0, UIntPtr.Zero); mouse_event(0x04, 0, 0, 0, UIntPtr.Zero); }
                    if (t == "dblclick") { mouse_event(0x02, 0, 0, 0, UIntPtr.Zero); mouse_event(0x04, 0, 0, 0, UIntPtr.Zero); }
                    if (t == "rclick") { mouse_event(0x08, 0, 0, 0, UIntPtr.Zero); mouse_event(0x10, 0, 0, 0, UIntPtr.Zero); }
                }
                else if (t == "scroll") mouse_event(0x0800, 0, 0, (uint)(int)(e.Num("dy") * -120), UIntPtr.Zero);
                else if (t == "text") { foreach (var ch in e.Str("text") ?? "") TypeChar(ch); }
                else if (t == "key")
                {
                    var key = e.Str("key") ?? "";
                    if (key == "Enter") Tap(0x0D); else if (key == "Backspace") Tap(0x08); else if (key == "Tab") Tap(0x09);
                    else if (key == "Escape") Tap(0x1B); else if (key.Length == 1) TypeChar(key[0]);
                }
            }
            catch { }
        }
        void Tap(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); }
        void TypeChar(char ch)
        {
            short vks = VkKeyScan(ch); byte vk = (byte)(vks & 0xFF); bool shift = (vks & 0x100) != 0;
            if (shift) keybd_event(0x10, 0, 0, UIntPtr.Zero);
            Tap(vk);
            if (shift) keybd_event(0x10, 0, 2, UIntPtr.Zero);
        }
        string GrabScreen()
        {
            try
            {
                var b = Screen.PrimaryScreen.Bounds;
                int tw = 1000, th = Math.Max(1, (int)(b.Height * (1000.0 / Math.Max(1, b.Width))));
                using (var full = new Bitmap(b.Width, b.Height))
                {
                    using (var g = Graphics.FromImage(full)) g.CopyFromScreen(b.Location, Point.Empty, b.Size);
                    using (var small = new Bitmap(full, new Size(tw, th)))
                    {
                        var enc = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
                        var ep = new System.Drawing.Imaging.EncoderParameters(1); ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 35L);
                        using (var ms = new MemoryStream()) { small.Save(ms, enc, ep); return Convert.ToBase64String(ms.ToArray()); }
                    }
                }
            }
            catch { return null; }
        }

        // ---------------- kashrus activity log ----------------
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll", CharSet = CharSet.Auto)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        static readonly object logLock = new object();
        string lastLogKey = "";
        void CaptureActivity()
        {
            try
            {
                if (!lastCfg.Bool("kashrus_log")) return;      // the office can turn the log off
                if (mode == "off" || mode == "admin") return;
                var h = GetForegroundWindow(); if (h == IntPtr.Zero) return;
                var sb = new System.Text.StringBuilder(512); GetWindowText(h, sb, 512);
                var title = sb.ToString().Trim();
                string app = "";
                try { uint pid; GetWindowThreadProcessId(h, out pid); app = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
                if (title.Length == 0 && app.Length == 0) return;
                var key = app + "|" + title;
                if (key == lastLogKey) return;                 // only log when the window changes
                lastLogKey = key;
                var e = new Dictionary<string, object> {
                    { "uid", Guid.NewGuid().ToString("N") },
                    { "at", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss") },
                    { "session_id", sess != null ? sess.Str("session_id") : null },
                    { "app", app }, { "title", title }, { "kind", "window" } };
                lock (logLock)
                {
                    var cur = new List<object>(Json.ReadFile(Paths.LogFile).Arr("entries")); cur.Add(e);
                    if (cur.Count > 5000) cur.RemoveRange(0, cur.Count - 5000);   // never grow without bound offline
                    Json.WriteFile(Paths.LogFile, new Dictionary<string, object> { { "entries", cur } });
                }
            }
            catch { }
        }
        void FlushLog()
        {
            object[] entries; lock (logLock) entries = Json.ReadFile(Paths.LogFile).Arr("entries");
            if (entries.Length == 0) return;
            var batch = entries.Take(300).ToArray();
            var r = api.Kiosk("log", new Dictionary<string, object> { { "entries", batch } });
            if (r.Status != 200) return;                        // keep them for next time (works offline)
            var sent = new HashSet<string>(batch.Select(x => ((Dictionary<string, object>)x).Str("uid")));
            lock (logLock)
            {
                var cur = Json.ReadFile(Paths.LogFile).Arr("entries").Where(x => !sent.Contains(((Dictionary<string, object>)x).Str("uid"))).ToArray();
                Json.WriteFile(Paths.LogFile, new Dictionary<string, object> { { "entries", cur } });
            }
        }

        public void AskLogout() { if (sess == null) return; SetMode("overlay"); screen.Send("confirm-logout"); }
        public void OpenStore() { if (sess == null) return; SetMode("overlay"); screen.Send("store", "client", sess.Obj("client")); }
        public void GoHome() { if (sess != null) { SetMode("home"); screen.Send("home", "data", sess); } }
        public void Relock() { if (mode == "admin") { Log.Write("admin mode ended"); SetMode("locked"); screen.Send("lock"); } }

        void EndSession(string reason, bool serverEnded)
        {
            Task.Run(() => EndSessionWork(reason, serverEnded));
            SetModeSafe("locked");
            screen.Send("ended", "reason", reason);
        }
        void SetModeSafe(string m) { if (screen.InvokeRequired) screen.Invoke((Action)(() => SetMode(m))); else SetMode(m); }

        // runs off the UI thread
        void EndSessionWork(string reason, bool serverEnded)
        {
            var s = sess; if (s == null) return;
            sess = null;
            Ui(() => { tickT.Stop(); SetMode("locked"); });
            var sid = s.Str("session_id") ?? "";
            if (offSeg != null) { offSeg["ended_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss"); AddOffline(offSeg); offSeg = null; }
            if (sid.StartsWith("off-")) { }   // already recorded as an offline event
            else if (!serverEnded) { var r = api.Kiosk("logout", new Dictionary<string, object> { { "session_id", sid }, { "reason", reason } }); if (r.Offline) Log.Write("logout offline – the server closes it later"); }
            try { File.Delete(Paths.StateFile); } catch { }
            Ui(() => { try { Clipboard.Clear(); } catch { } });
            ClearCredentials();
            Pipe.Ask("cleanup");
            var n = lastCfg.Obj("network");
            if (n != null && n.Str("default_ip") != null) Pipe.Ask("setip", "ip", n.Str("default_ip"));
            Log.Write("session end " + sid + " (" + reason + ")");
            Task.Run(() => SyncOffline());
        }
        void Ui(Action a) { try { if (screen.InvokeRequired) screen.Invoke(a); else a(); } catch { } }

        static void ClearCredentials()
        {
            // Windows saved passwords (Credential Manager) of the kiosk user
            try
            {
                var p = Process.Start(new ProcessStartInfo("cmdkey.exe", "/list") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
                var o = p.StandardOutput.ReadToEnd(); p.WaitForExit(5000);
                foreach (var line in o.Split('\n'))
                {
                    var i = line.IndexOf("Target:", StringComparison.OrdinalIgnoreCase); if (i < 0) continue;
                    var t = line.Substring(i + 7).Trim();
                    var eq = t.IndexOf("target="); if (eq >= 0) t = t.Substring(eq + 7);
                    Process.Start(new ProcessStartInfo("cmdkey.exe", "/delete:\"" + t + "\"") { UseShellExecute = false, CreateNoWindow = true }).WaitForExit(3000);
                }
            }
            catch (Exception e) { Log.Write("cmdkey: " + e.Message); }
        }

        void IdleCheck()
        {
            var k = lastCfg.Obj("kiosk"); var limit = k != null ? k.Num("idle_logout_min", 15) : 15;
            if (limit <= 0) return;
            var idle = IdleSeconds();
            if (idle < limit * 60) { if (idleWarnedAt != DateTime.MinValue) { idleWarnedAt = DateTime.MinValue; bar.Warn(null); } return; }
            if (idleWarnedAt == DateTime.MinValue) { idleWarnedAt = DateTime.Now; bar.Warn("קיינער נוצט נישט – ארויסלאגן אין 60 סעקונדעס"); return; }
            if ((DateTime.Now - idleWarnedAt).TotalSeconds >= 60) { idleWarnedAt = DateTime.MinValue; bar.Warn(null); EndSession("idle", false); }
        }

        void Launch(Dictionary<string, object> a)
        {
            var target = a.Str("target") ?? ""; var kind = a.Str("kind");
            try
            {
                if (kind == "url")
                {
                    var chrome = new[] { @"C:\Program Files\Google\Chrome\Application\chrome.exe", @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" }.FirstOrDefault(File.Exists);
                    if (chrome != null) Process.Start(chrome, "\"" + target + "\""); else Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
                }
                else
                {
                    string exe = target, args = "";
                    if (target.StartsWith("\"")) { var e = target.IndexOf('"', 1); exe = target.Substring(1, e - 1); args = target.Substring(e + 1).Trim(); }
                    else { var sp = target.IndexOf(' '); if (sp > 0 && !File.Exists(target)) { exe = target.Substring(0, sp); args = target.Substring(sp + 1); } }
                    Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = true });
                }
                screen.SendToBack();
            }
            catch (Exception e) { Log.Write("launch " + target + ": " + e.Message); screen.Send("message", "text", "מען קען נישט עפענען " + a.Str("name") + " אויף דעם קאמפיוטער."); }
        }

        // ---------------- service messages ----------------
        void Poll()
        {
            var r = Pipe.Ask("poll");
            foreach (var o in r.Arr("messages"))
            {
                var m = o as Dictionary<string, object>; if (m == null) continue;
                switch (m.Str("type"))
                {
                    case "command":
                        var c = m.Str("command") ?? "";
                        if ((c == "logout" || c == "lock") && sess != null) EndSession("admin", c == "logout");
                        else if (c.StartsWith("message:")) Notify(c.Substring(8));
                        break;
                    case "unlock": SetMode("admin"); break;
                    case "off": if (sess != null) EndSession("admin", false); SetMode("off"); Log.Write("switched off"); break;
                    case "on": if (mode == "off") { SetMode("locked"); screen.Send("lock"); Log.Write("switched on"); } break;
                    case "message": case "maintenance": Notify(m.Str("text")); break;
                    case "print_denied": Notify("🖨 " + m.Str("text")); break;
                    case "printed": if (sess != null && sess.Obj("client") != null && m.Num("balance") > 0) { sess.Obj("client")["credits"] = m.Num("balance"); bar.Refresh(sess); } break;
                    case "offline_print":
                        if (sess != null)
                        {
                            StartOffSeg();
                            ((List<object>)offSeg["prints"]).Add(new Dictionary<string, object> { { "printer_id", m.Num("printer_id") }, { "pages", m.Num("pages") }, { "color", m.Bool("color") } });
                            SaveOffSeg();
                        }
                        break;
                }
            }
        }
        void Notify(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
            if (mode == "locked" || mode == "overlay") screen.Send("message", "text", text);
            else bar.Warn(text, 10);
        }

        // ---------------- crash / power cut: pick the session back up ----------------
        void Resume()
        {
            var st = Json.ReadFile(Paths.StateFile);
            var s = st.Obj("session");
            if (s == null) { screen.Send("lock"); return; }
            var saved = st.Obj("offseg");
            if (saved != null) { saved["ended_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss"); AddOffline(saved); }
            var sid = s.Str("session_id") ?? "";
            if (sid.StartsWith("off-")) { try { File.Delete(Paths.StateFile); } catch { } screen.Send("lock"); return; }
            var r = api.Kiosk("status", new Dictionary<string, object> { { "session_id", sid } }, 8000);
            if (r.Status == 200 && !r.Data.Bool("ended")) { foreach (var kv in r.Data) s[kv.Key] = kv.Value; StartSession(s); Log.Write("resumed session " + sid); return; }
            try { File.Delete(Paths.StateFile); } catch { }
            screen.Send("lock");
        }
        void SaveState() { try { Json.WriteFile(Paths.StateFile, new Dictionary<string, object> { { "session", sess }, { "offseg", offSeg } }); } catch { } }

        // ---------------- login without internet ----------------
        static string Norm(string login)
        {
            login = (login ?? "").Trim().ToLowerInvariant();
            var digits = new string(login.Where(char.IsDigit).ToArray());
            return digits.Length >= 7 && !login.Contains("@") ? digits : login;
        }
        static readonly string CredFile = Path.Combine(Paths.Shared, "creds.bin");
        static Dictionary<string, object> Creds()
        {
            try { if (!File.Exists(CredFile)) return new Dictionary<string, object>(); return Json.Read(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(CredFile), null, DataProtectionScope.LocalMachine))); }
            catch { return new Dictionary<string, object>(); }
        }
        static Dictionary<string, object> Cred(string login) { return Creds().Obj(Norm(login)); }
        void SaveCred(string login, string password, Dictionary<string, object> d)
        {
            if (!lastCfg.Bool("offline_login") && lastCfg.Count > 0) return;
            try
            {
                var all = Creds(); var c = d.Obj("client");
                all[Norm(login)] = new Dictionary<string, object> { { "hash", Pw.Hash(password) }, { "client_id", c.Num("id") }, { "fname", (c.Str("name") ?? "").Split(' ')[0] }, { "name", c.Str("name") }, { "credits", c.Num("credits") }, { "subscription", d.Obj("subscription") }, { "filter", d.Obj("filter") }, { "seen", DateTime.UtcNow.ToString("o") } };
                File.WriteAllBytes(CredFile, ProtectedData.Protect(Encoding.UTF8.GetBytes(Json.Write(all)), null, DataProtectionScope.LocalMachine));
            }
            catch (Exception e) { Log.Write("save cred: " + e.Message); }
        }
        Dictionary<string, object> OfflineLogin(string login, string password)
        {
            if (lastCfg.Count > 0 && !lastCfg.Bool("offline_login")) throw new Exception("אן אינטערנעט קען מען זיך יעצט נישט אריינלאגן.");
            var c = Cred(login);
            if (c == null || !Pw.Check(password, c.Str("hash"))) throw new Exception("אן אינטערנעט קען מען זיך נאר אריינלאגן אויף א קאמפיוטער וואו דו ביסט שוין געווען. אדער דער פּאַסוואָרט איז נישט ריכטיג.");
            var ppm = lastCfg.Obj("kiosk") != null ? lastCfg.Obj("kiosk").Num("price_per_min", 1) : 1;
            var sub = c.Obj("subscription");
            double minutesLeft = Math.Floor(c.Num("credits") / ppm) + (sub != null ? (sub.Str("minutes_left") == null ? 100000 : sub.Num("minutes_left")) : 0);
            if (minutesLeft < 1) throw new Exception("נישט גענוג קרעדיט. קויף ביים אפיס.");
            var d = new Dictionary<string, object> {
                { "session_id", "off-" + Guid.NewGuid().ToString("N") },
                { "client", new Dictionary<string, object> { { "id", c.Num("client_id") }, { "name", c.Str("name") }, { "credits", c.Num("credits") } } },
                { "subscription", sub }, { "minutes_left", minutesLeft }, { "unlimited", sub != null && sub.Str("minutes_left") == null }, { "filter", c.Obj("filter") }, { "offline", true }, { "price_per_min", ppm } };
            offSeg = new Dictionary<string, object> { { "uid", Guid.NewGuid().ToString("N") }, { "client_id", c.Num("client_id") }, { "started_at", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss") }, { "minutes", 0 }, { "prints", new List<object>() } };
            Log.Write("offline login client " + c.Num("client_id"));
            return d;
        }

        static double IdleSeconds() { var li = new LASTINPUTINFO(); li.cbSize = (uint)Marshal.SizeOf(li); GetLastInputInfo(ref li); return ((uint)Environment.TickCount - li.dwTime) / 1000.0; }
        [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
        [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
    }

    // ---------------- the full-screen WebView2 window ----------------
    class ScreenForm : Form
    {
        readonly Agent agent; readonly WebView2 web = new WebView2();
        readonly Queue<string> pending = new Queue<string>(); bool ready;
        public ScreenForm(Agent a)
        {
            agent = a;
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(12, 12, 14); KeyPreview = true; Text = "Right Click Kiosk";
            web.Dock = DockStyle.Fill; web.DefaultBackgroundColor = Color.FromArgb(12, 12, 14);
            Controls.Add(web);
            Load += async (s, e) => await Init();
            FormClosing += (s, e) => { if (e.CloseReason == CloseReason.UserClosing) e.Cancel = true; };
        }
        async Task Init()
        {
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Paths.Shared, "webview-" + Environment.UserName));
                await web.EnsureCoreWebView2Async(env);
                var w = web.CoreWebView2;
                w.Settings.AreDevToolsEnabled = false; w.Settings.AreDefaultContextMenusEnabled = false; w.Settings.IsZoomControlEnabled = false;
                w.Settings.AreBrowserAcceleratorKeysEnabled = false; w.Settings.IsStatusBarEnabled = false; w.Settings.IsPasswordAutosaveEnabled = false; w.Settings.IsGeneralAutofillEnabled = false;
                w.SetVirtualHostNameToFolderMapping("kiosk.local", Paths.AppDir, CoreWebView2HostResourceAccessKind.Allow);
                w.NewWindowRequested += (s, e) => e.Handled = true;
                w.WebMessageReceived += OnMessage;
                w.NavigationCompleted += (s, e) => { ready = true; while (pending.Count > 0) w.PostWebMessageAsString(pending.Dequeue()); };
                w.Navigate("https://kiosk.local/lock.html");
            }
            catch (Exception e) { Log.Write("webview: " + e); }
        }
        async void OnMessage(object s, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> m; try { m = Json.Read(e.TryGetWebMessageAsString()); } catch { return; }
            var id = m.Str("id");
            object data = null; string error = null;
            try { data = await agent.FromPage(m.Str("cmd"), m.Obj("args") ?? new Dictionary<string, object>()); }
            catch (Exception ex) { error = ex.Message; }
            Post(Json.Write(new Dictionary<string, object> { { "id", id }, { "ok", error == null }, { "data", data }, { "error", error } }));
        }
        void Post(string json)
        {
            if (InvokeRequired) { BeginInvoke((Action)(() => Post(json))); return; }
            if (!ready || web.CoreWebView2 == null) { pending.Enqueue(json); return; }
            web.CoreWebView2.PostWebMessageAsString(json);
        }
        public void Send(string ev, params object[] kv)
        {
            var d = new Dictionary<string, object> { { "event", ev } };
            for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
            Post(Json.Write(d));
        }
        public void Place(string mode)
        {
            if (InvokeRequired) { Invoke((Action)(() => Place(mode))); return; }
            var scr = Screen.PrimaryScreen;
            if (mode == "admin" || mode == "off") { Hide(); return; }
            if (!Visible) Show();
            if (mode == "home") { TopMost = false; Bounds = scr.WorkingArea; }
            else { Bounds = scr.Bounds; TopMost = true; Activate(); }
        }
        protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= 0x80; /*WS_EX_TOOLWINDOW: not in Alt+Tab*/ return cp; } }
    }

    // ---------------- small bar on top of everything during a session ----------------
    class MiniBar : Form
    {
        readonly Agent agent; readonly Label info = new Label(); readonly Label warn = new Label(); readonly Label multi = new Label();
        readonly Button home = new Button(), buy = new Button(), outB = new Button(), relock = new Button();
        DateTime warnUntil = DateTime.MaxValue;
        bool admin;
        public MiniBar(Agent a)
        {
            agent = a;
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(20, 20, 22); ForeColor = Color.White; RightToLeft = RightToLeft.Yes; Font = new Font("Segoe UI", 10f);
            Size = new Size(640, 38);
            var s = Screen.PrimaryScreen.WorkingArea; Location = new Point(s.Left + (s.Width - Width) / 2, s.Top);
            info.Dock = DockStyle.Fill; info.TextAlign = ContentAlignment.MiddleRight; info.Padding = new Padding(10, 0, 10, 0);
            multi.Dock = DockStyle.Top; multi.Height = 0; multi.BackColor = Color.FromArgb(120, 52, 0); multi.ForeColor = Color.FromArgb(255, 200, 150); multi.TextAlign = ContentAlignment.MiddleCenter; multi.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
            warn.Dock = DockStyle.Bottom; warn.Height = 0; warn.BackColor = Color.FromArgb(252, 116, 0); warn.TextAlign = ContentAlignment.MiddleCenter;
            foreach (var b in new[] { outB, buy, home, relock }) { b.Dock = DockStyle.Left; b.Width = 96; b.FlatStyle = FlatStyle.Flat; b.FlatAppearance.BorderSize = 0; b.ForeColor = Color.White; b.Cursor = Cursors.Hand; }
            outB.Text = "ארויסלאגן"; outB.BackColor = Color.FromArgb(252, 116, 0); outB.Click += (x, e) => agent.AskLogout();
            buy.Text = "🛒 קויפן"; buy.BackColor = Color.FromArgb(45, 45, 50); buy.Click += (x, e) => agent.OpenStore();
            home.Text = "🏠 היים"; home.BackColor = Color.FromArgb(45, 45, 50); home.Click += (x, e) => agent.GoHome();
            relock.Text = "🔒 פארשליסן"; relock.BackColor = Color.FromArgb(252, 116, 0); relock.Visible = false; relock.Click += (x, e) => agent.Relock();
            Controls.Add(info); Controls.Add(home); Controls.Add(buy); Controls.Add(outB); Controls.Add(relock); Controls.Add(warn); Controls.Add(multi);
            var t = new System.Windows.Forms.Timer { Interval = 1000 }; t.Tick += (x, e) => { if (DateTime.Now > warnUntil) Warn(null); if (Visible) TopMost = true; }; t.Start();
            Region = Region.FromHrgn(CreateRoundRectRgn(0, 0, Width + 1, Height + 1, 14, 14));
        }
        public bool Admin
        {
            set
            {
                if (InvokeRequired) { Invoke((Action)(() => Admin = value)); return; }
                admin = value; relock.Visible = value; outB.Visible = buy.Visible = home.Visible = !value;
                if (value) info.Text = "אדמין מאדע – דער קאמפיוטער איז אפן";
            }
        }
        public void Refresh(Dictionary<string, object> s)
        {
            if (InvokeRequired) { BeginInvoke((Action)(() => Refresh(s))); return; }
            if (admin || s == null) return;
            var c = s.Obj("client");
            var left = s.Bool("unlimited") ? "אן שיעור" : Mins(s.Num("minutes_left"));
            var n = (int)s.Num("computers", 1);
            var mh = n > 1 ? 24 : 0;
            if (multi.Height != mh) { multi.Height = mh; Resize2(); }
            multi.Text = n > 1 ? "💻 אריינגעלאגט אויף " + n + " קאמפיוטערס · די צייט גייט \u2066×" + n + "\u2069" : "";
            info.Text = (c != null ? c.Str("name") : "") + "   ·   נאך: " + left + "   ·   קרעדיט: " + (c != null ? Math.Round(c.Num("credits"), 2).ToString() : "") + (s.Str("session_id") != null && s.Str("session_id").StartsWith("off-") ? "   ·   אן אינטערנעט" : "");
        }
        public void Warn(string text, int seconds = 0)
        {
            if (InvokeRequired) { BeginInvoke((Action)(() => Warn(text, seconds))); return; }
            warn.Text = text ?? ""; warn.Height = text == null ? 0 : 30; Resize2();
            warnUntil = text != null && seconds > 0 ? DateTime.Now.AddSeconds(seconds) : DateTime.MaxValue;
        }
        void Resize2() { Height = 38 + warn.Height + multi.Height; Region = Region.FromHrgn(CreateRoundRectRgn(0, 0, Width + 1, Height + 1, 14, 14)); }
        static string Mins(double m) { var x = (int)Math.Round(m); var h = x / 60; return h > 0 ? h + ":" + (x % 60).ToString("00") + " שעה" : (x % 60) + " מינ׳"; }
        protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= 0x80 | 0x08000000; /*tool window, no activate*/ return cp; } }
        protected override bool ShowWithoutActivation { get { return true; } }
        [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int l, int t, int r, int b, int w, int h);
    }

    // ---------------- hide/show the Windows taskbar ----------------
    static class Taskbar
    {
        [DllImport("user32.dll")] static extern IntPtr FindWindow(string cls, string name);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
        public static void Show(bool show)
        {
            var t = FindWindow("Shell_TrayWnd", null); if (t != IntPtr.Zero) ShowWindow(t, show ? 5 : 0);
            var t2 = FindWindow("Shell_SecondaryTrayWnd", null); if (t2 != IntPtr.Zero) ShowWindow(t2, show ? 5 : 0);
        }
    }

    // ---------------- block Windows key, Alt+Tab, Alt+F4, Ctrl+Esc ----------------
    class KeyHook
    {
        delegate IntPtr Proc(int code, IntPtr w, IntPtr l);
        readonly Proc proc; readonly IntPtr hook; readonly Func<bool> active;
        public KeyHook(Func<bool> isActive)
        {
            active = isActive; proc = Hook;
            using (var p = Process.GetCurrentProcess()) using (var m = p.MainModule) hook = SetWindowsHookEx(13, proc, GetModuleHandle(m.ModuleName), 0);
        }
        IntPtr Hook(int code, IntPtr w, IntPtr l)
        {
            if (code >= 0 && active())
            {
                var vk = Marshal.ReadInt32(l); var flags = Marshal.ReadInt32(l, 8);
                bool alt = (flags & 0x20) != 0, ctrl = (GetAsyncKeyState(0x11) & 0x8000) != 0;
                if (vk == 0x5B || vk == 0x5C) return (IntPtr)1;                     // Windows keys
                if (alt && (vk == 0x09 || vk == 0x1B || vk == 0x73 || vk == 0x20)) return (IntPtr)1;   // Alt+Tab, Alt+Esc, Alt+F4, Alt+Space
                if (ctrl && vk == 0x1B) return (IntPtr)1;                            // Ctrl+Esc
            }
            return CallNextHookEx(hook, code, w, l);
        }
        [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, Proc fn, IntPtr mod, uint thread);
        [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
        [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    }
}
