// Tray icon: starts the server invisibly, shows its status and shuts it down cleanly.
// To rebuild after a change: see "Tray icon" in README.md.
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

  readonly string root, node, port, dataDir, logFile;
  /** Installed with the installer: Node and the game page are already included. */
  readonly bool installed;
  readonly object logLock = new object();
  readonly Control ui = new Control();
  readonly NotifyIcon icon = new NotifyIcon();
  readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 2000 };
  readonly ToolStripMenuItem status = Info(true), players = Info(false), round = Info(false);
  readonly ToolStripMenuItem manage, restart;
  public readonly ContextMenuStrip Menu = new ContextMenuStrip();

  Process server; // the build step or the server itself
  State state;
  int online;
  bool asking, closing, welcome;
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
        MessageBox.Show("Windowwasher is already running. You will find its icon in the bottom right next to the clock, sometimes behind the ^ arrow.", "Windowwasher", MessageBoxButtons.OK, MessageBoxIcon.Information);
        return;
      }
      Application.Run(new Tray(AppDomain.CurrentDomain.BaseDirectory));
    }
  }

  public Tray(string folder) {
    root = folder.TrimEnd('\\');
    port = Port;
    string own = Path.Combine(root, @"node\node.exe");
    string system = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe");
    installed = File.Exists(own);
    node = installed ? own : File.Exists(system) ? system : "node.exe";
    // After installation the program folder is read-only. Stored separately, your players also survive an update.
    dataDir = Environment.GetEnvironmentVariable("DATA_DIR") ?? (installed
      ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Windowwasher")
      : Path.Combine(root, "data"));
    logFile = Path.Combine(installed ? dataDir : root, "server.log");
    Directory.CreateDirectory(dataDir);
    ui.CreateControl();
    GC.KeepAlive(ui.Handle); // actually creates the window, so BeginInvoke works

    manage = new ToolStripMenuItem("Open admin page", null, delegate { Open("http://localhost:" + port + "/admin"); });
    restart = new ToolStripMenuItem("Restart server", null, delegate { if (Sure("restart")) { StopServer(); StartServer(); } });
    var password = new ToolStripMenuItem("Change password\u2026", null, delegate { AskPassword(false); });
    Menu.Items.AddRange(new ToolStripItem[] {
      status, players, round, new ToolStripSeparator(),
      manage, new ToolStripMenuItem("Open log", null, delegate { Open(logFile); }), password, restart, new ToolStripSeparator(),
      new ToolStripMenuItem("Shut down server", null, delegate { if (Sure("shut it down")) Quit(); }),
    });
    Menu.Opening += delegate { Ask(); };
    icon.ContextMenuStrip = Menu;
    // Also with the left mouse button, because that is what everyone tries first.
    icon.MouseUp += (s, e) => {
      if (e.Button == MouseButtons.Left) typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(icon, null);
    };
    timer.Tick += delegate { Ask(); };
    icon.Visible = true;
    // beheer.json is the name used up to version 1.1; the server renames it.
    if (!File.Exists(Path.Combine(dataDir, "admin.json")) && !File.Exists(Path.Combine(dataDir, "beheer.json"))) welcome = AskPassword(true);
    StartServer();
    timer.Start();
  }

  // ---------- Server ----------

  void StartServer() {
    lastError = "";
    online = 0;
    try { File.WriteAllText(logFile, "", Encoding.UTF8); } catch (IOException) { }
    Show(State.Starting, "Server is starting\u2026");
    if (installed) { Launch("server/main.ts --online --tray", delegate { Failed(); }); return; }
    // Build the game page first, and only then start the server: it reads everything at startup.
    Launch("node_modules/vite/bin/vite.js build", ok => {
      if (ok) Launch("server/main.ts --online --tray", delegate { Failed(); });
      else Failed();
    });
  }

  Process Prepare(string args) {
    var p = new Process { StartInfo = new ProcessStartInfo(node, args) {
      WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
      RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
      StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
    } };
    p.StartInfo.EnvironmentVariables["NO_COLOR"] = "1";
    p.StartInfo.EnvironmentVariables["DATA_DIR"] = dataDir;
    return p;
  }

  void Launch(string args, Action<bool> done) {
    var p = Prepare(args);
    p.EnableRaisingEvents = true;
    p.OutputDataReceived += (s, e) => Log(e.Data);
    p.ErrorDataReceived += (s, e) => { if (!string.IsNullOrWhiteSpace(e.Data) && lastError == "") lastError = e.Data.Trim(); Log(e.Data); };
    p.Exited += delegate {
      p.WaitForExit(); // first receive all output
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
      lastError = "Node.js was not found. Please reinstall Node.js.";
      Failed();
    }
  }

  /** The server stops by itself when its input closes. That also happens if this program disappears. */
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
    Show(State.Stopped, "Server has stopped");
    if (lastError == "") lastError = "Check the log to see what went wrong.";
    players.Text = lastError.Length > 90 ? lastError.Substring(0, 89) + "\u2026" : lastError;
    icon.ShowBalloonTip(8000, "Windowwasher has stopped", lastError.Length > 200 ? lastError.Substring(0, 200) : lastError, ToolTipIcon.Warning);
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
    string who = online == 1 ? "There is still 1 player online" : "There are still " + online + " players online";
    return MessageBox.Show(who + ". Do you still want to " + what + "?", "Windowwasher", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
  }

  // ---------- Password ----------

  /** Asks for a new admin password; true when it has been set. */
  bool AskPassword(bool first) {
    using (var form = new PasswordForm(first, SetPassword)) return form.ShowDialog() == DialogResult.OK;
  }

  /** Returns null on success, otherwise the error message. */
  public string SetPassword(string password) {
    try {
      using (var p = Prepare("server/password.ts")) {
        p.Start();
        byte[] text = new UTF8Encoding(false).GetBytes(password + "\n" + password + "\n");
        p.StandardInput.BaseStream.Write(text, 0, text.Length);
        p.StandardInput.BaseStream.Close();
        p.StandardOutput.ReadToEnd();
        string error = p.StandardError.ReadToEnd().Trim();
        p.WaitForExit();
        return p.ExitCode == 0 ? null : error;
      }
    } catch (Exception e) { return "The password could not be saved: " + e.Message; }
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
        // Only our own server counts, not another one that happens to use this port.
        if (s != null && Convert.ToInt32(s["pid"]) == p.Id) Update(s);
        else if (state == State.Running) Show(State.Starting, "Server is not responding");
      }));
    });
  }

  void Update(Dictionary<string, object> s) {
    var names = new List<string>();
    foreach (object n in (System.Collections.IEnumerable)s["players"]) names.Add(((string)n).Replace("&", "&&"));
    online = names.Count;
    if (welcome) { welcome = false; manage.PerformClick(); } // first time: go straight to the admin page
    Show(State.Running, "Server running: " + online + " of " + s["max"] + " players online");
    players.Text = online == 0 ? "Nobody is here yet" : "Players: " + string.Join(", ", names.ToArray());
    var r = s["round"] as Dictionary<string, object>;
    if (r == null) { round.Text = "No round in progress"; return; }
    int left = Convert.ToInt32(r["left"]);
    round.Text = string.Format("Round: {0}% clean, {1}:{2:00} left", r["percent"], left / 60, left % 60);
  }

  State? drawn;
  void Show(State next, string text) {
    state = next;
    status.Text = text;
    icon.Text = "Windowwasher\n" + text;
    if (next != State.Running) players.Text = round.Text = "";
    players.Visible = next != State.Starting;
    round.Visible = next == State.Running;
    manage.Enabled = next == State.Running;
    if (drawn == next) return;
    drawn = next;
    var old = icon.Icon;
    icon.Icon = Draw(next);
    if (old != null) { DestroyIcon(old.Handle); old.Dispose(); }
  }

  /** The window with a coloured dot: green is running, orange is starting, red has stopped. */
  Icon Draw(State s) {
    int n = SystemInformation.SmallIconSize.Width;
    using (var b = new Bitmap(n, n))
    using (var g = Graphics.FromImage(b)) {
      // The first image in the .ico file is a plain 256 by 256 PNG.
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

  // ---------- Helpers ----------

  void Log(string line) {
    if (line == null) return;
    lock (logLock) try { File.AppendAllText(logFile, line + Environment.NewLine, Encoding.UTF8); } catch (IOException) { }
  }
  static void Open(string what) {
    try { Process.Start(new ProcessStartInfo(what) { UseShellExecute = true }); }
    catch (Exception e) { MessageBox.Show(e.Message, "Windowwasher"); }
  }
}

public class PasswordForm : Form {
  public PasswordForm(bool first, Func<string, string> save) {
    Text = "Windowwasher";
    Font = new Font("Segoe UI", 9.75f);
    FormBorderStyle = FormBorderStyle.FixedDialog;
    MaximizeBox = MinimizeBox = false;
    StartPosition = FormStartPosition.CenterScreen;
    ShowInTaskbar = TopMost = true;
    AutoSize = true;
    AutoSizeMode = AutoSizeMode.GrowAndShrink;
    Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);

    var box = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(16) };
    int wide = Font.Height * 22;
    Func<string, Label> label = t => new Label { Text = t, AutoSize = true, MaximumSize = new Size(wide, 0), Margin = new Padding(3, 8, 3, 2) };
    var one = new TextBox { UseSystemPasswordChar = true, Width = wide, MaxLength = 200 };
    var two = new TextBox { UseSystemPasswordChar = true, Width = wide, MaxLength = 200 };
    var error = label("");
    error.ForeColor = Color.Firebrick;
    error.Visible = false;
    var ok = new Button { Text = "Save", AutoSize = true, Padding = new Padding(8, 2, 8, 2) };
    var cancel = new Button { Text = first ? "Later" : "Cancel", AutoSize = true, Padding = new Padding(8, 2, 8, 2), DialogResult = DialogResult.Cancel };
    var row = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 12, 0, 0) };
    row.Controls.AddRange(new Control[] { ok, cancel });
    box.Controls.AddRange(new Control[] {
      label(first
        ? "Welcome! Choose a password for the admin page. That is where you create the links your friends use to join."
        : "Choose a new password for the admin page. Your friends' links will keep working."),
      label("Password (at least 12 characters)"), one, label("Once more"), two, error, row,
    });
    Controls.Add(box);
    AcceptButton = ok;
    CancelButton = cancel;

    ok.Click += delegate {
      string problem = one.Text.Length < 12 ? "Use at least 12 characters." : one.Text != two.Text ? "The passwords do not match." : save(one.Text);
      if (problem == null) { DialogResult = DialogResult.OK; return; }
      error.Text = problem;
      error.Visible = true;
      one.Focus();
    };
  }
}
