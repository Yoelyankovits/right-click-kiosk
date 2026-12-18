// Right Click Kiosk – Windows service (runs as SYSTEM, starts with Windows, cannot be closed by a customer)
// - keeps the lock-screen program (agent) running in the kiosk user's session, restarts it within 2 seconds if it is closed
// - talks to the server: settings, commands from the admin (logout, restart, unlock, uninstall)
// - changes the computer's IP address for the customer's filter level
// - controls every print job: counts pages, asks the server, prints or cancels
// - cleans the kiosk user's files and browsers after each customer
// - every night: Windows updates, update of this program, restart
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace RightClick
{
    public class KioskService : ServiceBase
    {
        public static void Main(string[] args)
        {
            Log.Name = "service";
            if (args.Length > 0 && args[0] == "/console") { var s = new KioskService(); s.OnStart(null); Console.WriteLine("running, press Enter to stop"); Console.ReadLine(); s.OnStop(); return; }
            ServiceBase.Run(new KioskService());
        }

        public KioskService() { ServiceName = "RightClickKiosk"; CanStop = true; CanShutdown = true; AutoLog = true; }

        Config cfg; Api api;
        volatile bool stopping;
        readonly object stateLock = new object();
        string agentState = "locked";       // locked / session / admin / maintenance
        string sessionId = null; bool sessionOffline = false;
        readonly Queue<Dictionary<string, object>> toAgent = new Queue<Dictionary<string, object>>();
        Dictionary<string, object> cfgCache = new Dictionary<string, object>();
        DateTime lastMaintenanceDay = DateTime.MinValue;
        bool unlockedByAdmin = false;
        bool disabledByAdmin = false;     // admin switched this computer off: a normal computer until switched on again
        readonly List<Thread> threads = new List<Thread>();

        protected override void OnStart(string[] args)
        {
            Directory.CreateDirectory(Paths.Shared);
            cfg = Config.Load(); api = new Api(cfg);
            cfgCache = Json.ReadFile(Paths.CacheFile);
            disabledByAdmin = cfgCache.Bool("disabled");
            Log.Write("service start, server " + cfg.Server);
            Start(PipeLoop); Start(ServerLoop); Start(WatchdogLoop); Start(PrintLoop); Start(MaintenanceLoop);
        }
        void Start(ThreadStart t) { var th = new Thread(() => { while (!stopping) { try { t(); } catch (Exception e) { Log.Write("thread error: " + e); Thread.Sleep(3000); } } }) { IsBackground = true }; th.Start(); threads.Add(th); }
        protected override void OnStop() { stopping = true; Log.Write("service stop"); }
        protected override void OnShutdown() { stopping = true; }

        void Tell(string type, params object[] kv)
        {
            var d = new Dictionary<string, object> { { "type", type } };
            for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
            lock (toAgent) { toAgent.Enqueue(d); while (toAgent.Count > 50) toAgent.Dequeue(); }
        }

        // ---------------- pipe: requests from the agent ----------------
        void PipeLoop()
        {
            var sec = new PipeSecurity();
            sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
            sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
            while (!stopping)
            {
                using (var server = new NamedPipeServerStream(Pipe.Name, PipeDirection.InOut, 10, PipeTransmissionMode.Byte, PipeOptions.None, 4096, 4096, sec))
                {
                    server.WaitForConnection();
                    var r = new StreamReader(server, Encoding.UTF8);
                    var w = new StreamWriter(server, new UTF8Encoding(false)) { AutoFlush = true };
                    Dictionary<string, object> answer;
                    try { answer = Handle(Json.Read(r.ReadLine())); } catch (Exception e) { answer = new Dictionary<string, object> { { "error", e.Message } }; }
                    try { w.WriteLine(Json.Write(answer)); } catch { }
                }
            }
        }

        Dictionary<string, object> Ok(params object[] kv) { var d = new Dictionary<string, object> { { "ok", true } }; for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1]; return d; }

        Dictionary<string, object> Handle(Dictionary<string, object> q)
        {
            switch (q.Str("cmd"))
            {
                case "state":
                    {
                        string prev; lock (stateLock) { prev = agentState; agentState = q.Str("state") ?? "locked"; sessionId = q.Str("session_id"); sessionOffline = q.Bool("offline"); }
                        if (prev != agentState) Log.Write("state " + prev + " -> " + agentState);
                        if (agentState == "session" && prev != "session") Shelly(true);
                        if (agentState != "session" && prev == "session") Shelly(false);
                        if (agentState != "admin") unlockedByAdmin = false;
                        return Ok();
                    }
                case "poll":
                    {
                        var list = new List<object>();
                        lock (toAgent) while (toAgent.Count > 0) list.Add(toAgent.Dequeue());
                        return Ok("messages", list.ToArray(), "disabled", disabledByAdmin);
                    }
                case "setip": SetIp(q.Str("ip")); return Ok();
                case "cleanup": Cleanup(); return Ok();
                case "unlock":
                    if (!CheckCode(q.Str("code"))) return new Dictionary<string, object> { { "error", "דער קאָד איז נישט ריכטיג" } };
                    unlockedByAdmin = true; Log.Write("unlocked with emergency code"); return Ok();
                case "uninstall":
                    if (!CheckCode(q.Str("code"))) return new Dictionary<string, object> { { "error", "דער קאָד איז נישט ריכטיג" } };
                    new Thread(Uninstall) { IsBackground = true }.Start(); return Ok();
                case "restart": if (!CheckCode(q.Str("code"))) return new Dictionary<string, object> { { "error", "דער קאָד איז נישט ריכטיג" } }; Restart("admin code"); return Ok();
                case "updates-now": if (!CheckCode(q.Str("code"))) return new Dictionary<string, object> { { "error", "דער קאָד איז נישט ריכטיג" } }; new Thread(() => Maintenance(true)) { IsBackground = true }.Start(); return Ok();
            }
            return new Dictionary<string, object> { { "error", "unknown" } };
        }

        bool CheckCode(string code)
        {
            if (string.IsNullOrEmpty(code)) return false;
            var fromServer = cfgCache.Str("emergency_hash");
            return Pw.Check(code, cfg.EmergencyHash) || Pw.Check(code, fromServer);
        }

        // ---------------- server: config + admin commands every 20 seconds ----------------
        void ServerLoop()
        {
            var r = api.Kiosk("config", new Dictionary<string, object> { { "app_version", InstalledVersion() } });
            if (r.Status == 200)
            {
                cfgCache = r.Data;
                try { Json.WriteFile(Paths.CacheFile, r.Data); } catch { }
                var dis = r.Data.Bool("disabled");
                if (dis != disabledByAdmin) { disabledByAdmin = dis; Log.Write(dis ? "switched OFF by admin" : "switched ON by admin"); Tell(dis ? "off" : "on"); if (!dis) foreach (var name in PrinterNames()) if (PrinterFor(name) != null) PrinterControl(name, 1); }
                EnsurePrintersPaused();
                var cmd = r.Data.Str("command");
                if (!string.IsNullOrEmpty(cmd)) DoCommand(cmd);
                SyncOfflineIfAny();
            }
            Sleep(20000);
        }
        void DoCommand(string cmd)
        {
            Log.Write("command from admin: " + cmd);
            if (cmd == "restart") { Tell("message", "text", "דער קאמפיוטער ריסטארט זיך..."); Thread.Sleep(3000); Restart("admin"); }
            else if (cmd == "uninstall") new Thread(Uninstall) { IsBackground = true }.Start();
            else if (cmd == "unlock") { unlockedByAdmin = true; Tell("unlock"); }
            else if (cmd == "updates") new Thread(() => Maintenance(true)) { IsBackground = true }.Start();
            else if (cmd == "reinstall") new Thread(() => { Tell("message", "text", "דער פראגראם ווערט פריש אינסטאלירט. דער קאמפיוטער וועט זיך ריסטארטן."); try { SelfUpdate(true); } catch (Exception e) { Log.Write("reinstall: " + e.Message); } }) { IsBackground = true }.Start();
            else if (cmd == "disable" || cmd == "enable") { }   // handled through the "disabled" setting above
            else Tell("command", "command", cmd);   // logout / lock / message:...
        }
        void SyncOfflineIfAny()
        {
            // the agent normally sends offline usage; this is the backup if the agent is not running
            var off = Json.ReadFile(Paths.OfflineFile);
            var evs = off.Arr("events");
            if (evs.Length == 0 || agentState == "session") return;
            var r = api.Kiosk("sync", new Dictionary<string, object> { { "events", evs } });
            if (r.Status != 200) return;
            var done = new HashSet<string>(r.Data.Arr("done").Select(x => Convert.ToString(x)));
            var left = evs.Where(e => !done.Contains(((Dictionary<string, object>)e).Str("uid"))).ToArray();
            try { Json.WriteFile(Paths.OfflineFile, new Dictionary<string, object> { { "events", left } }); } catch { }
        }

        void Shelly(bool on)
        {
            var ip = cfgCache.Str("shelly_ip");
            if (string.IsNullOrEmpty(ip)) return;
            new Thread(() => Api.SimpleGet("http://" + ip + "/relay/0?turn=" + (on ? "on" : "off"))) { IsBackground = true }.Start();
        }

        // ---------------- watchdog: keep the agent alive in the kiosk user's session ----------------
        string policiesAppliedFor = null;
        void WatchdogLoop()
        {
            Sleep(2000);
            uint sid = WTSGetActiveConsoleSessionId();
            if (sid == 0xFFFFFFFF) return;
            var user = SessionUser(sid);
            if (string.IsNullOrEmpty(user) || !user.Equals(cfg.KioskUser, StringComparison.OrdinalIgnoreCase)) return;   // an admin is logged in: leave him alone
            if (policiesAppliedFor != user + sid) { try { ApplyUserPolicies(); policiesAppliedFor = user + sid; } catch (Exception e) { Log.Write("policies: " + e.Message); } }
            if (Process.GetProcessesByName("RightClickAgent").Any(p => p.SessionId == sid)) return;
            Log.Write("agent not running in session " + sid + ", starting it");
            LaunchInSession(sid, Path.Combine(Paths.AppDir, "RightClickAgent.exe"));
        }

        static string SessionUser(uint sid)
        {
            IntPtr buf; int len;
            if (!WTSQuerySessionInformation(IntPtr.Zero, sid, 5 /*WTSUserName*/, out buf, out len)) return null;
            try { return Marshal.PtrToStringUni(buf); } finally { WTSFreeMemory(buf); }
        }

        static void LaunchInSession(uint sid, string exe)
        {
            IntPtr token = IntPtr.Zero, dup = IntPtr.Zero, env = IntPtr.Zero;
            try
            {
                if (!WTSQueryUserToken(sid, out token)) { Log.Write("WTSQueryUserToken failed " + Marshal.GetLastWin32Error()); return; }
                var sa = new SECURITY_ATTRIBUTES(); sa.nLength = Marshal.SizeOf(sa);
                if (!DuplicateTokenEx(token, 0x02000000 /*MAXIMUM_ALLOWED*/, ref sa, 2 /*impersonation*/, 1 /*primary*/, out dup)) return;
                CreateEnvironmentBlock(out env, dup, false);
                var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(si); si.lpDesktop = "winsta0\\default";
                PROCESS_INFORMATION pi;
                if (!CreateProcessAsUser(dup, null, "\"" + exe + "\"", ref sa, ref sa, false, 0x00000400 /*CREATE_UNICODE_ENVIRONMENT*/, env, Path.GetDirectoryName(exe), ref si, out pi))
                    Log.Write("CreateProcessAsUser failed " + Marshal.GetLastWin32Error());
                else { CloseHandle(pi.hProcess); CloseHandle(pi.hThread); }
            }
            finally { if (env != IntPtr.Zero) DestroyEnvironmentBlock(env); if (dup != IntPtr.Zero) CloseHandle(dup); if (token != IntPtr.Zero) CloseHandle(token); }
        }

        string KioskSid() { try { return ((SecurityIdentifier)new NTAccount(Environment.MachineName, cfg.KioskUser).Translate(typeof(SecurityIdentifier))).Value; } catch { return null; } }

        // customers cannot open Task Manager, the registry, PowerShell, cmd, or lock/switch the user
        void ApplyUserPolicies()
        {
            var sid = KioskSid(); if (sid == null) return;
            using (var hku = Registry.Users.OpenSubKey(sid, true))
            {
                if (hku == null) return;
                using (var k = hku.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Policies\System"))
                { k.SetValue("DisableTaskMgr", 1); k.SetValue("DisableLockWorkstation", 1); k.SetValue("DisableChangePassword", 1); k.SetValue("DisableRegistryTools", 1); }
                using (var k = hku.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"))
                {
                    k.SetValue("DisallowRun", 1);
                    using (var d = k.CreateSubKey("DisallowRun"))
                    {
                        var block = new[] { "powershell.exe", "powershell_ise.exe", "pwsh.exe", "regedit.exe", "mmc.exe", "taskmgr.exe", "msconfig.exe", "gpedit.msc", "compmgmt.msc", "services.msc", "wscript.exe", "cscript.exe", "mshta.exe", "Autoruns.exe", "procexp.exe", "procexp64.exe" };
                        for (int i = 0; i < block.Length; i++) d.SetValue((i + 1).ToString(), block[i]);
                    }
                }
                using (var k = hku.CreateSubKey(@"Software\Policies\Microsoft\Windows\System")) k.SetValue("DisableCMD", 2);   // no command prompt, but programs that use .bat still work
            }
        }

        // ---------------- network: IP address for the customer's filter level ----------------
        string currentIp = null;
        void SetIp(string ip)
        {
            var netcfg = cfgCache.Obj("network");
            if (netcfg == null || !netcfg.Bool("enabled") || string.IsNullOrEmpty(ip) || ip == currentIp) return;
            var mask = netcfg.Str("mask") ?? "255.255.255.0"; var gw = netcfg.Str("gateway");
            var nic = NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => n.OperationalStatus == OperationalStatus.Up && (n.NetworkInterfaceType == NetworkInterfaceType.Ethernet || n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) && n.GetIPProperties().GatewayAddresses.Count > 0)
                   ?? NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType == NetworkInterfaceType.Ethernet);
            if (nic == null) { Log.Write("setip: no network card"); return; }
            if (string.IsNullOrEmpty(gw)) { var g = nic.GetIPProperties().GatewayAddresses.FirstOrDefault(); if (g != null) gw = g.Address.ToString(); }
            Run("netsh", "interface ipv4 set address name=\"" + nic.Name + "\" static " + ip + " " + mask + (string.IsNullOrEmpty(gw) ? "" : " " + gw));
            var d1 = netcfg.Str("dns1"); var d2 = netcfg.Str("dns2");
            if (!string.IsNullOrEmpty(d1)) Run("netsh", "interface ipv4 set dnsservers name=\"" + nic.Name + "\" static " + d1 + " primary validate=no");
            if (!string.IsNullOrEmpty(d2)) Run("netsh", "interface ipv4 add dnsservers name=\"" + nic.Name + "\" " + d2 + " index=2 validate=no");
            Run("ipconfig", "/flushdns");
            currentIp = ip; Log.Write("ip set to " + ip + " on " + nic.Name);
        }

        static string Run(string exe, string args, int waitMs = 60000)
        {
            try
            {
                var p = Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true });
                var o = p.StandardOutput.ReadToEnd(); p.WaitForExit(waitMs); return o;
            }
            catch (Exception e) { Log.Write("run " + exe + ": " + e.Message); return ""; }
        }

        // ---------------- cleanup after each customer ----------------
        static readonly string[] KeepProcesses = { "explorer", "rightclickagent", "msedgewebview2", "sihost", "ctfmon", "svchost", "runtimebroker", "dwm", "csrss", "winlogon", "fontdrvhost", "taskhostw", "shellexperiencehost", "startmenuexperiencehost", "searchhost", "searchapp", "searchui", "textinputhost", "conhost", "smartscreen", "securityhealthsystray", "dllhost", "lockapp", "applicationframehost", "luxafor", "luxafor flag", "useroobebroker", "widgets", "phoneexperiencehost", "systemsettingsbroker", "audiodg", "igfxem", "rtkaudiouservice64", "onedrive" };
        void Cleanup()
        {
            Log.Write("cleanup start");
            uint sid = WTSGetActiveConsoleSessionId();
            foreach (var p in Process.GetProcesses())
            {
                try { if (p.SessionId == sid && !KeepProcesses.Contains(p.ProcessName.ToLower())) { p.Kill(); } } catch { }
            }
            Thread.Sleep(1500);
            foreach (var q in PrinterNames()) CancelAllJobs(q);
            var ksid = KioskSid();
            string profile = null;
            if (ksid != null) using (var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\" + ksid)) profile = k != null ? (string)k.GetValue("ProfileImagePath") : null;
            if (profile == null) profile = Path.Combine(Path.GetDirectoryName(Environment.GetFolderPath(Environment.SpecialFolder.CommonDocuments)) ?? @"C:\Users", cfg.KioskUser);
            var c = (cfgCache.Obj("settings")) ?? new Dictionary<string, object>();
            bool files = !c.ContainsKey("cleanup_files") || c.Bool("cleanup_files"), browsers = !c.ContainsKey("cleanup_browsers") || c.Bool("cleanup_browsers");
            var dirs = new List<string>();
            if (files) dirs.AddRange(new[] { "Desktop", "Downloads", "Documents", "Pictures", "Videos", "Music", "Favorites", "Contacts", "Links", "Saved Games", "Searches", @"OneDrive", @"AppData\Local\Temp", @"AppData\Roaming\Microsoft\Windows\Recent", @"AppData\Local\Microsoft\Windows\INetCache" });
            if (browsers) dirs.AddRange(new[] { @"AppData\Local\Google\Chrome\User Data", @"AppData\Local\Microsoft\Edge\User Data", @"AppData\Roaming\Mozilla\Firefox\Profiles", @"AppData\Local\Mozilla\Firefox\Profiles", @"AppData\Roaming\Opera Software", @"AppData\Local\BraveSoftware", @"AppData\Local\Microsoft\Windows\INetCookies", @"AppData\Roaming\Zoom", @"AppData\Local\Microsoft\Teams", @"AppData\Roaming\Microsoft\Teams", @"AppData\Local\Microsoft\Office\16.0\Wef", @"AppData\Local\Microsoft\IdentityCache", @"AppData\Local\Microsoft\OneAuth", @"AppData\Local\Packages\Microsoft.AAD.BrokerPlugin_cw5n1h2txyewy\AC\TokenBroker" });
            foreach (var d in dirs) EmptyDir(Path.Combine(profile, d));
            if (ksid != null) using (var hku = Registry.Users.OpenSubKey(ksid, true))
                {
                    if (hku != null)
                    {
                        foreach (var key in new[] { @"Software\Microsoft\Office\16.0\Common\Identity\Identities", @"Software\Microsoft\Office\16.0\Common\Identity\Profiles", @"Software\Microsoft\Office\16.0\Word\File MRU", @"Software\Microsoft\Office\16.0\Excel\File MRU", @"Software\Microsoft\Office\16.0\PowerPoint\File MRU", @"Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs", @"Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU", @"Software\Microsoft\Windows\CurrentVersion\Explorer\TypedPaths", @"Software\Microsoft\Internet Explorer\TypedURLs" })
                            try { hku.DeleteSubKeyTree(key, false); } catch { }
                    }
                }
            Log.Write("cleanup done");
        }
        static void EmptyDir(string dir)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                foreach (var f in Directory.GetFiles(dir)) { try { File.SetAttributes(f, FileAttributes.Normal); File.Delete(f); } catch { } }
                foreach (var d in Directory.GetDirectories(dir)) { try { Directory.Delete(d, true); } catch { EmptyDir(d); } }
            }
            catch { }
        }

        // ---------------- printing ----------------
        readonly HashSet<string> handled = new HashSet<string>();
        static IEnumerable<string> PrinterNames() { foreach (string p in System.Drawing.Printing.PrinterSettings.InstalledPrinters) yield return p; }

        Dictionary<string, object> PrinterFor(string windowsName)
        {
            foreach (var o in cfgCache.Arr("printers"))
            {
                var p = o as Dictionary<string, object>;
                if (p != null && string.Equals((p.Str("windows_name") ?? "").Trim(), windowsName.Trim(), StringComparison.OrdinalIgnoreCase)) return p;
            }
            return null;
        }

        void EnsurePrintersPaused()
        {
            if (disabledByAdmin) { foreach (var name in PrinterNames()) if (PrinterFor(name) != null) PrinterControl(name, 2); return; }
            foreach (var name in PrinterNames()) if (PrinterFor(name) != null) PrinterControl(name, 1 /*pause*/);
        }

        void PrintLoop()
        {
            Sleep(700);
            if (cfgCache.Arr("printers").Length == 0) return;
            foreach (var name in PrinterNames())
            {
                var pr = PrinterFor(name);
                foreach (var job in Jobs(name))
                {
                    var key = name + "#" + job.Id + "#" + job.Submitted;
                    if (handled.Contains(key)) continue;
                    if ((job.Status & 0x8) != 0) continue;    // still spooling, wait for all pages
                    handled.Add(key);
                    DecideJob(name, pr, job);
                }
            }
            if (handled.Count > 5000) handled.Clear();
        }

        void DecideJob(string printer, Dictionary<string, object> pr, JobInfo job)
        {
            string sid; bool offline, inSession;
            lock (stateLock) { sid = sessionId; offline = sessionOffline; inSession = agentState == "session" || agentState == "admin"; }
            if (agentState == "admin" || unlockedByAdmin || disabledByAdmin) { ReleaseJob(printer, job.Id); return; }   // admin / switched off: free
            if (!inSession || pr == null)
            {
                Log.Write("print cancelled (" + (pr == null ? "printer not in the system: " + printer : "nobody logged in") + ")");
                SetJob(printer, job.Id, 5 /*delete*/);
                if (pr == null && inSession) Tell("print_denied", "text", "דער פּרינטער איז נישט ערלויבט: " + printer);
                return;
            }
            int pages = Math.Max(1, job.TotalPages) * Math.Max(1, job.Copies);
            bool color = pr.Bool("has_color") && job.Color;
            if (offline || sid == null || sid.StartsWith("off-"))
            {
                Tell("offline_print", "printer_id", pr.Num("id"), "pages", pages, "color", color);
                ReleaseJob(printer, job.Id); return;
            }
            var r = api.Kiosk("print", new Dictionary<string, object> { { "session_id", sid }, { "printer_id", pr.Num("id") }, { "pages", pages }, { "color", color } });
            if (r.Status == 200) { Tell("printed", "pages", pages, "color", color, "cost", r.Data.Num("cost"), "from_subscription", r.Data.Num("from_subscription"), "balance", r.Data.Obj("client") != null ? r.Data.Obj("client").Num("credits") : 0); ReleaseJob(printer, job.Id); }
            else if (r.Offline) { Tell("offline_print", "printer_id", pr.Num("id"), "pages", pages, "color", color); ReleaseJob(printer, job.Id); }
            else { SetJob(printer, job.Id, 5); Tell("print_denied", "text", r.Error ?? "מען קען נישט דרוקן"); }
        }

        // the printer queue is kept paused; to let one job out: hold the others, open the queue, wait, close it again
        void ReleaseJob(string printer, int jobId)
        {
            var others = Jobs(printer).Where(j => j.Id != jobId).Select(j => j.Id).ToList();
            foreach (var o in others) SetJob(printer, o, 1 /*pause*/);
            SetJob(printer, jobId, 2 /*resume*/);
            PrinterControl(printer, 2 /*resume*/);
            var until = DateTime.Now.AddSeconds(180);
            while (DateTime.Now < until && Jobs(printer).Any(j => j.Id == jobId)) Thread.Sleep(500);
            PrinterControl(printer, 1 /*pause*/);
            foreach (var o in others) SetJob(printer, o, 2);
        }
        void CancelAllJobs(string printer) { foreach (var j in Jobs(printer)) SetJob(printer, j.Id, 5); }

        class JobInfo { public int Id; public uint Status; public int TotalPages; public int Copies = 1; public bool Color; public string Submitted; }

        static List<JobInfo> Jobs(string printer)
        {
            var list = new List<JobInfo>();
            IntPtr h; var pd = new PRINTER_DEFAULTS { DesiredAccess = 0x000F000C /*PRINTER_ALL_ACCESS*/ };
            if (!OpenPrinter(printer, out h, ref pd)) { pd.DesiredAccess = 0x00020008; if (!OpenPrinter(printer, out h, ref pd)) return list; }
            try
            {
                int needed, returned;
                EnumJobs(h, 0, 255, 2, IntPtr.Zero, 0, out needed, out returned);
                if (needed <= 0) return list;
                var buf = Marshal.AllocHGlobal(needed);
                try
                {
                    if (!EnumJobs(h, 0, 255, 2, buf, needed, out needed, out returned)) return list;
                    int size = Marshal.SizeOf(typeof(JOB_INFO_2));
                    for (int i = 0; i < returned; i++)
                    {
                        var ji = (JOB_INFO_2)Marshal.PtrToStructure(new IntPtr(buf.ToInt64() + i * size), typeof(JOB_INFO_2));
                        var j = new JobInfo { Id = (int)ji.JobId, Status = ji.Status, TotalPages = (int)ji.TotalPages, Submitted = ji.Submitted.wHour + ":" + ji.Submitted.wMinute + ":" + ji.Submitted.wSecond + "." + ji.Submitted.wMilliseconds };
                        if (ji.pDevMode != IntPtr.Zero)
                        {
                            int fields = Marshal.ReadInt32(ji.pDevMode, 72);
                            if ((fields & 0x100) != 0) j.Copies = Marshal.ReadInt16(ji.pDevMode, 86);
                            if ((fields & 0x800) != 0) j.Color = Marshal.ReadInt16(ji.pDevMode, 92) == 2;
                        }
                        list.Add(j);
                    }
                }
                finally { Marshal.FreeHGlobal(buf); }
            }
            finally { ClosePrinter(h); }
            return list;
        }
        static void SetJob(string printer, int jobId, int command)
        {
            IntPtr h; var pd = new PRINTER_DEFAULTS { DesiredAccess = 0x000F000C };
            if (!OpenPrinter(printer, out h, ref pd)) return;
            try { SetJob(h, jobId, 0, IntPtr.Zero, command); } finally { ClosePrinter(h); }
        }
        static void PrinterControl(string printer, int command)
        {
            IntPtr h; var pd = new PRINTER_DEFAULTS { DesiredAccess = 0x000F000C /*PRINTER_ALL_ACCESS*/ };
            if (!OpenPrinter(printer, out h, ref pd)) return;
            try { SetPrinter(h, 0, IntPtr.Zero, command); } finally { ClosePrinter(h); }
        }

        // ---------------- nightly: Windows updates, program update, restart ----------------
        void MaintenanceLoop()
        {
            Sleep(30000);
            var k = cfgCache.Obj("kiosk");
            if (k == null) return;
            var mode = k.Str("restart_mode") ?? "daily";
            if (mode == "off") return;
            var at = (k.Str("restart_time") ?? "03:00").Split(':');
            int hh = int.Parse(at[0]), mm = at.Length > 1 ? int.Parse(at[1]) : 0;
            var now = DateTime.Now;
            if (mode == "weekly" && (int)now.DayOfWeek != (int)k.Num("restart_day")) return;
            if (lastMaintenanceDay.Date == now.Date) return;
            var due = now.Date.AddHours(hh).AddMinutes(mm);
            if (now < due || now > due.AddHours(3)) return;   // window of 3 hours after the set time
            if (agentState == "session") return;               // someone is using it: try again in 30 seconds
            if (disabledByAdmin && !k.Bool("active")) return;
            lastMaintenanceDay = now.Date;
            Maintenance(false);
        }

        void Maintenance(bool now)
        {
            Log.Write("maintenance start");
            Tell("maintenance", "text", "דער קאמפיוטער מאכט זיך אפדעיטס. ער וועט זיך באלד ריסטארטן.");
            try { SelfUpdate(); } catch (Exception e) { Log.Write("self update: " + e.Message); }
            try { WindowsUpdate(); } catch (Exception e) { Log.Write("windows update: " + e.Message); }
            Restart("maintenance");
        }

        void WindowsUpdate()
        {
            Type t = Type.GetTypeFromProgID("Microsoft.Update.Session");
            dynamic session = Activator.CreateInstance(t);
            dynamic searcher = session.CreateUpdateSearcher();
            dynamic result = searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'");
            int count = result.Updates.Count;
            Log.Write("windows updates found: " + count);
            if (count == 0) return;
            dynamic coll = Activator.CreateInstance(Type.GetTypeFromProgID("Microsoft.Update.UpdateColl"));
            for (int i = 0; i < count; i++) { dynamic u = result.Updates.Item(i); try { if (!u.EulaAccepted) u.AcceptEula(); } catch { } coll.Add(u); }
            dynamic dl = session.CreateUpdateDownloader(); dl.Updates = coll; dl.Download();
            dynamic inst = session.CreateUpdateInstaller(); inst.Updates = coll;
            dynamic ir = inst.Install();
            Log.Write("windows updates installed, result " + ir.ResultCode);
        }

        string InstalledVersion() { try { return File.ReadAllText(Path.Combine(Paths.AppDir, "version.txt")).Trim(); } catch { return "0"; } }

        void SelfUpdate() { SelfUpdate(false); }
        void SelfUpdate(bool force)
        {
            var r = api.Kiosk("app", null, 60000);
            if (r.Status != 200) { Log.Write("update: server not reachable"); return; }
            var ver = r.Data.Str("version");
            if (string.IsNullOrEmpty(ver) || (!force && ver == InstalledVersion())) return;
            var files = r.Data.Obj("files"); if (files == null || files.Count == 0) return;
            Log.Write("updating program " + InstalledVersion() + " -> " + ver);
            var src = Path.Combine(Paths.AppDir, "src-new"); if (Directory.Exists(src)) Directory.Delete(src, true); Directory.CreateDirectory(src);
            foreach (var f in files) File.WriteAllText(Path.Combine(src, Path.GetFileName(f.Key)), Convert.ToString(f.Value), new UTF8Encoding(false));
            var outDir = Path.Combine(Paths.AppDir, "new"); if (Directory.Exists(outDir)) Directory.Delete(outDir, true); Directory.CreateDirectory(outDir);
            var log = Run(Path.Combine(Paths.AppDir, "build.cmd"), "\"" + src + "\" \"" + outDir + "\"", 180000);
            if (!File.Exists(Path.Combine(outDir, "RightClickService.exe")) || !File.Exists(Path.Combine(outDir, "RightClickAgent.exe"))) { Log.Write("build failed: " + log); return; }
            File.WriteAllText(Path.Combine(outDir, "version.txt"), ver);
            if (File.Exists(Path.Combine(src, "lock.html"))) File.Copy(Path.Combine(src, "lock.html"), Path.Combine(outDir, "lock.html"), true);
            // the files are swapped by a small script after this service stops, then the computer restarts
            var cmd = Path.Combine(Paths.AppDir, "apply-update.cmd");
            File.WriteAllText(cmd, "@echo off\r\nping -n 8 127.0.0.1 >nul\r\ntaskkill /f /im RightClickAgent.exe >nul 2>&1\r\nxcopy /y /q \"" + outDir + "\\*\" \"" + Paths.AppDir + "\\\" >nul\r\nxcopy /y /q /e /i \"" + src + "\" \"" + Path.Combine(Paths.AppDir, "src") + "\" >nul\r\nshutdown /r /t 5 /f\r\n");
            Process.Start(new ProcessStartInfo("cmd.exe", "/c \"" + cmd + "\"") { CreateNoWindow = true, UseShellExecute = false });
            stopping = true;
            Thread.Sleep(1000);
            Environment.Exit(0);
        }

        void Restart(string why) { Log.Write("restart: " + why); Run("shutdown", "/r /t 10 /f /c \"Right Click Kiosk\"", 5000); }

        void Uninstall()
        {
            Log.Write("uninstall requested");
            Tell("message", "text", "די סיסטעם ווערט אראפגענומען פון דעם קאמפיוטער...");
            foreach (var name in PrinterNames()) PrinterControl(name, 2);   // open the printers again
            var ps = Path.Combine(Paths.AppDir, "uninstall.ps1");
            Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + ps + "\" -Quiet") { CreateNoWindow = true, UseShellExecute = false });
        }

        void Sleep(int ms) { for (int i = 0; i < ms / 200 && !stopping; i++) Thread.Sleep(200); }

        // ---------------- Windows API ----------------
        [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
        [DllImport("wtsapi32.dll", SetLastError = true)] static extern bool WTSQueryUserToken(uint sessionId, out IntPtr token);
        [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode)] static extern bool WTSQuerySessionInformation(IntPtr server, uint sessionId, int infoClass, out IntPtr buffer, out int bytes);
        [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr p);
        [DllImport("advapi32.dll", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr existing, uint access, ref SECURITY_ATTRIBUTES sa, int level, int type, out IntPtr newToken);
        [DllImport("userenv.dll", SetLastError = true)] static extern bool CreateEnvironmentBlock(out IntPtr env, IntPtr token, bool inherit);
        [DllImport("userenv.dll")] static extern bool DestroyEnvironmentBlock(IntPtr env);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool CreateProcessAsUser(IntPtr token, string app, string cmd, ref SECURITY_ATTRIBUTES pa, ref SECURITY_ATTRIBUTES ta, bool inherit, uint flags, IntPtr env, string dir, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
        [StructLayout(LayoutKind.Sequential)] struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public bool bInheritHandle; }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
        [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

        [StructLayout(LayoutKind.Sequential)] struct PRINTER_DEFAULTS { public IntPtr pDatatype; public IntPtr pDevMode; public int DesiredAccess; }
        [StructLayout(LayoutKind.Sequential)] struct SYSTEMTIME { public ushort wYear, wMonth, wDayOfWeek, wDay, wHour, wMinute, wSecond, wMilliseconds; }
        [StructLayout(LayoutKind.Sequential)]
        struct JOB_INFO_2
        {
            public uint JobId; public IntPtr pPrinterName, pMachineName, pUserName, pDocument, pNotifyName, pDatatype, pPrintProcessor, pParameters, pDriverName, pDevMode, pStatus, pSecurityDescriptor;
            public uint Status, Priority, Position, StartTime, UntilTime, TotalPages, Size; public SYSTEMTIME Submitted; public uint Time, PagesPrinted;
        }
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string name, out IntPtr h, ref PRINTER_DEFAULTS pd);
        [DllImport("winspool.drv")] static extern bool ClosePrinter(IntPtr h);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumJobs(IntPtr h, int first, int count, int level, IntPtr buf, int cb, out int needed, out int returned);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetJob(IntPtr h, int jobId, int level, IntPtr job, int command);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetPrinter(IntPtr h, int level, IntPtr p, int command);
    }
}
