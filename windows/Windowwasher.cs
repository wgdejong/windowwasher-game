// Icoontje bij de klok: start de server onzichtbaar, toont de status en sluit hem netjes af.
// Opnieuw maken na een wijziging: zie "Icoontje bij de klok" in README.md.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Windowwasher")]
[assembly: AssemblyProduct("Windowwasher")]

public class Tray : ApplicationContext {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr handle);

  enum State { Starting, Running, Stopped }

  readonly string root, node, port, logFile;
  readonly object logLock = new object();
  readonly Control ui = new Control();
  readonly NotifyIcon icon = new NotifyIcon();
  readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 2000 };
  readonly ToolStripMenuItem status = Info(true), players = Info(false), round = Info(false);
  readonly ToolStripMenuItem manage, restart;
  public readonly ContextMenuStrip Menu = new ContextMenuStrip();

  Process server; // de bouwstap of de server zelf
  State state;
  int online;
  bool asking, closing;
  string lastError = "";

  static ToolStripMenuItem Info(bool bold) {
    var item = new ToolStripMenuItem { Enabled = false };
    if (bold) item.Font = new Font(item.Font, FontStyle.Bold);
    return item;
  }

  public static string Port { get { return Environment.GetEnvironmentVariable("PORT") ?? "3000"; } }

  [STAThread]
  static void Main() {
    SetProcessDPIAware();
    Application.EnableVisualStyles();
    bool first;
    using (new Mutex(true, "Windowwasher-" + Port, out first)) {
      if (!first) {
        MessageBox.Show("Windowwasher draait al. Je vindt het icoontje rechtsonder bij de klok, soms achter het pijltje ^.", "Windowwasher", MessageBoxButtons.OK, MessageBoxIcon.Information);
        return;
      }
      Application.Run(new Tray(AppDomain.CurrentDomain.BaseDirectory));
    }
  }

  public Tray(string folder) {
    root = folder.TrimEnd('\\');
    port = Port;
    logFile = Path.Combine(root, "server.log");
    string installed = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe");
    node = File.Exists(installed) ? installed : "node.exe";
    ui.CreateControl();
    GC.KeepAlive(ui.Handle); // maakt het venster echt aan, zodat BeginInvoke werkt

    manage = new ToolStripMenuItem("Beheer openen", null, delegate { Open("http://localhost:" + port + "/beheer"); });
    restart = new ToolStripMenuItem("Server opnieuw starten", null, delegate { if (Sure("opnieuw starten")) { StopServer(); StartServer(); } });
    Menu.Items.AddRange(new ToolStripItem[] {
      status, players, round, new ToolStripSeparator(),
      manage, new ToolStripMenuItem("Logboek openen", null, delegate { Open(logFile); }), restart, new ToolStripSeparator(),
      new ToolStripMenuItem("Server afsluiten", null, delegate { if (Sure("afsluiten")) Quit(); }),
    });
    Menu.Opening += delegate { Ask(); };
    icon.ContextMenuStrip = Menu;
    // Ook met de linkermuisknop, want dat probeert iedereen eerst.
    icon.MouseUp += (s, e) => {
      if (e.Button == MouseButtons.Left) typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(icon, null);
    };
    timer.Tick += delegate { Ask(); };
    icon.Visible = true;
    StartServer();
    timer.Start();
  }

  // ---------- Server ----------

  void StartServer() {
    lastError = "";
    online = 0;
    try { File.WriteAllText(logFile, "", Encoding.UTF8); } catch (IOException) { }
    Show(State.Starting, "Server start op\u2026");
    // Eerst de spelpagina bouwen, daarna pas de server: die leest alles bij het starten in.
    Launch("node_modules/vite/bin/vite.js build", ok => {
      if (ok) Launch("server/main.ts --online --tray", delegate { Failed(); });
      else Failed();
    });
  }

  void Launch(string args, Action<bool> done) {
    var p = new Process { EnableRaisingEvents = true, StartInfo = new ProcessStartInfo(node, args) {
      WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
      RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
      StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
    } };
    p.StartInfo.EnvironmentVariables["NO_COLOR"] = "1";
    p.OutputDataReceived += (s, e) => Log(e.Data);
    p.ErrorDataReceived += (s, e) => { if (!string.IsNullOrWhiteSpace(e.Data) && lastError == "") lastError = e.Data.Trim(); Log(e.Data); };
    p.Exited += delegate {
      p.WaitForExit(); // eerst alle uitvoer binnen
      bool ok = p.ExitCode == 0;
      ui.BeginInvoke((Action)(() => { if (server == p) { server = null; done(ok); } }));
    };
    server = p;
    try {
      p.Start();
      p.BeginOutputReadLine();
      p.BeginErrorReadLine();
    } catch (System.ComponentModel.Win32Exception) {
      server = null;
      lastError = "Node.js is niet gevonden. Installeer Node.js opnieuw.";
      Failed();
    }
  }

  /** De server stopt zelf zodra zijn invoer dichtgaat. Dat gebeurt ook als dit programma wegvalt. */
  void StopServer() {
    var p = server;
    server = null;
    if (p == null) return;
    try {
      p.StandardInput.Close();
      if (!p.WaitForExit(4000)) { p.Kill(); p.WaitForExit(2000); }
    } catch (InvalidOperationException) { }
  }

  void Failed() {
    Show(State.Stopped, "Server is gestopt");
    if (lastError == "") lastError = "Kijk in het logboek wat er misging.";
    players.Text = lastError.Length > 90 ? lastError.Substring(0, 89) + "\u2026" : lastError;
    icon.ShowBalloonTip(8000, "Windowwasher is gestopt", lastError.Length > 200 ? lastError.Substring(0, 200) : lastError, ToolTipIcon.Warning);
  }

  public void Quit() {
    if (closing) return;
    closing = true;
    timer.Stop();
    icon.Visible = false;
    StopServer();
    icon.Dispose();
    ExitThread();
  }

  bool Sure(string what) {
    if (state != State.Running || online == 0) return true;
    string who = online == 1 ? "Er is nog 1 speler online" : "Er zijn nog " + online + " spelers online";
    return MessageBox.Show(who + ". Toch " + what + "?", "Windowwasher", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
  }

  // ---------- Status ----------

  void Ask() {
    var p = server;
    if (asking || closing || p == null || state == State.Stopped) return;
    asking = true;
    ThreadPool.QueueUserWorkItem(delegate {
      Dictionary<string, object> s = null;
      try {
        var r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/status");
        r.Proxy = null;
        r.Timeout = r.ReadWriteTimeout = 1500;
        using (var res = r.GetResponse())
        using (var text = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
          s = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text.ReadToEnd());
      } catch (Exception) { }
      ui.BeginInvoke((Action)(() => {
        asking = false;
        if (closing || server != p) return;
        // Alleen onze eigen server telt, niet een andere die toevallig deze poort heeft.
        if (s != null && Convert.ToInt32(s["pid"]) == p.Id) Update(s);
        else if (state == State.Running) Show(State.Starting, "Server reageert niet");
      }));
    });
  }

  void Update(Dictionary<string, object> s) {
    var names = new List<string>();
    foreach (object n in (System.Collections.IEnumerable)s["players"]) names.Add(((string)n).Replace("&", "&&"));
    online = names.Count;
    Show(State.Running, "Server draait: " + online + " van " + s["max"] + " spelers online");
    players.Text = online == 0 ? "Er is nog niemand" : "Spelers: " + string.Join(", ", names.ToArray());
    var r = s["round"] as Dictionary<string, object>;
    if (r == null) { round.Text = "Geen ronde bezig"; return; }
    int left = Convert.ToInt32(r["left"]);
    round.Text = string.Format("Ronde: {0}% schoon, nog {1}:{2:00}", r["percent"], left / 60, left % 60);
  }

  State? drawn;
  void Show(State next, string text) {
    state = next;
    status.Text = text;
    icon.Text = "Windowwasher\n" + text;
    if (next != State.Running) players.Text = round.Text = "";
    players.Visible = next != State.Starting;
    round.Visible = manage.Enabled = next == State.Running;
    if (drawn == next) return;
    drawn = next;
    var old = icon.Icon;
    icon.Icon = Draw(next);
    if (old != null) { DestroyIcon(old.Handle); old.Dispose(); }
  }

  /** Het raam met een gekleurd bolletje: groen draait, oranje start op, rood gestopt. */
  Icon Draw(State s) {
    int n = SystemInformation.SmallIconSize.Width;
    using (var b = new Bitmap(n, n))
    using (var g = Graphics.FromImage(b)) {
      // Het eerste plaatje in het .ico-bestand is een gewone PNG van 256 bij 256.
      byte[] ico = File.ReadAllBytes(Path.Combine(root, "Windowwasher.ico"));
      using (var png = new MemoryStream(ico, BitConverter.ToInt32(ico, 18), BitConverter.ToInt32(ico, 14))) using (var img = new Bitmap(png)) {
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.DrawImage(img, 0, 0, n, n);
      }
      g.SmoothingMode = SmoothingMode.AntiAlias;
      float d = n * 0.5f;
      g.FillEllipse(Brushes.White, n - d, n - d, d, d);
      var color = s == State.Running ? Color.FromArgb(30, 160, 70) : s == State.Starting ? Color.DarkOrange : Color.FromArgb(215, 40, 35);
      using (var brush = new SolidBrush(color)) g.FillEllipse(brush, n - d * 0.9f, n - d * 0.9f, d * 0.8f, d * 0.8f);
      return Icon.FromHandle(b.GetHicon());
    }
  }

  // ---------- Hulpjes ----------

  void Log(string line) {
    if (line == null) return;
    lock (logLock) try { File.AppendAllText(logFile, line + Environment.NewLine, Encoding.UTF8); } catch (IOException) { }
  }
  static void Open(string what) {
    try { Process.Start(new ProcessStartInfo(what) { UseShellExecute = true }); }
    catch (Exception e) { MessageBox.Show(e.Message, "Windowwasher"); }
  }
}
