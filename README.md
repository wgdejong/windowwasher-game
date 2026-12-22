# Windowwasher

Online game for up to 6 friends: washing windows together in a residential neighbourhood. You wash windows against the clock, earn money for better tools and silly hats, and get in each other's way as much as possible.

## Getting started

Required: Node.js 24 or newer. Open a terminal in this folder. The commands below use `npm.cmd`, because Windows blocks `npm` in PowerShell by default; on Linux it is simply `npm`.

1. `npm.cmd install` (first time only)
2. `npm.cmd run password` to set your admin password
3. `npm.cmd start`
4. Open http://localhost:3000/admin, log in and create a link for yourself and for each friend
5. Open a link to play

Just testing? Create two links and open them in two separate windows next to each other.

## Playing online from your own PC

1. Have your router forward TCP port 3000 to port 3000 on this PC. Give the PC a fixed address in the router.
2. Allow the game in Windows Firewall. Open PowerShell as administrator. First remove any rule that blocks Node, because that takes precedence:
   `Remove-NetFirewallRule -DisplayName "Node.js JavaScript Runtime"`
   `New-NetFirewallRule -DisplayName "Windowwasher" -Direction Inbound -Program "C:\Program Files\nodejs\node.exe" -Protocol TCP -LocalPort 3000 -Action Allow`
3. Double-click the Windowwasher icon on your desktop, or `Windowwasher.exe` in this folder. From a terminal you can also use `npm.cmd run start:online`.
4. On http://localhost:3000/admin, enter your internet address under "Address for friends" and create a link for each friend. The links stay listed there, so you can share them again later.

Nobody gets in without a personal link. The admin page only works on this PC itself. Traffic is not encrypted, so do not share secrets in the chat. Your friends' browsers may warn that the connection is not secure.

Done playing online? Choose "Shut down server" in the tray menu, or press Ctrl+C in the terminal. To close it off completely, also remove the rule in your router and delete the firewall rule with `Remove-NetFirewallRule -DisplayName "Windowwasher"`.

### Tray icon

Just downloaded this from GitHub? Then build the program first with `windows\build.cmd`. It uses the compiler included in Windows.

`Windowwasher.exe` starts the server without a window and puts an icon next to the clock: green is running, orange is starting, red has stopped. Click it to see who is online and how the round is going, and to open the admin page or the log (`server.log`), change the password, restart or shut down.

The source code is in `windows/Windowwasher.cs`. After a change, rebuild the program with `windows\build.cmd`; shut it down first. To see messages live, use `Windowwasher.cmd`, which opens an ordinary window.

## Installer for another PC

`npm.cmd run installer` creates `installer/Windowwasher-installer.exe` (about 27 MB). It contains everything, including Node.js. Your own players and password are never included. Required to build it: Inno Setup 6 (`winget install JRSoftware.InnoSetup`).

- Only needed if you want to run a server yourself. To join a game, a link in the browser is all you need.
- The file has no digital signature, so Windows shows a warning: choose "More info" and then "Run anyway".
- The installer asks for administrator rights, for the program folder and the firewall rule. You set up port forwarding in the router yourself.
- You choose a password when you first start it. You can change it later via the tray icon.
- Players, password and log are stored in `%LOCALAPPDATA%\Windowwasher`. They are kept when you update and also after uninstalling; to get rid of them, delete that folder yourself.
- To update: raise `version` in `package.json`, build again and run the new installer. Shut down the server first.

## How to play

1. Walk to the white van and press E to start a round. You can also do this on the admin page.
2. Stand in front of a dirty window and press E. Drag with the left mouse button to soap and with the right mouse button to squeegee it clean. Q switches tools, which is handy on a touchpad.
3. Dark windows have a double layer of dirt: soap and squeegee those twice.
4. Bucket empty? Fill it with E at the van or at an outdoor tap. There is a tap on the wall of every second house, below a blue sign with a drop. When your bucket runs low, a blue sign on screen points to the nearest water. If you get pushed, you spill half of it.
5. Upstairs windows: pick up a ladder at the van with R, place it below the window with E and climb with E. W is up, S is down, Space lets go. At the top, press E to wash.

The neighbourhood is a square: four streets you can walk around in a loop, with a courtyard in the middle. You can fill your bucket at its fountain too. On the map in the top left, houses with dirty windows are orange. Each round has dirty windows in two streets; with more players that becomes three or four.

There is one ladder for every two players. Turning quickly with a ladder on your shoulder knocks others over. And anyone on a ladder can be shaken off from below with F.

## Money and shop

Every window you clean earns money: € 10 downstairs and € 15 upstairs, and one and a half times as much with a double layer of dirt. Cleaning the whole neighbourhood in time earns € 50 extra. A broken pane costs € 25. All money goes into one shared pot.

Press B at the white van to open the shop. Wider sponges and squeegees, bigger buckets, faster shoes and extra ladders are for everyone; a hat is just for you. Money, gear and hats are kept, even when the server restarts. Prices and earnings are in `shared/gear.ts`.

## Surprises

Now and then something happens during a round, shown in a yellow bar at the top:

- **Storm:** loose ladders can blow over, but the rain fills your bucket.
- **Heatwave:** suds dry up, so squeegee them off right away.
- **Bird invasion:** many more birds show up.
- **Rush job:** clean the marked house in time for € 75.

## Residents

Residents wave, grumble if their window stays dirty for long, sometimes give a € 5 tip and get angry about a broken pane. Sometimes someone opens the window right where you are standing on the ladder. You get 3 seconds' warning: climb down or jump off with Space, or you end up in the garden.

## Throwing sponges

Hold T to aim and release to throw. Hit a friend and they get foam on their screen for a few seconds. On a dirty window it soaps a patch for you, upstairs too. You can also hit a bird, the dog or the officer. Every throw costs some water.

## Awards

After a round, players receive awards such as Shine master, Sharpshooter or Suds king. Below that you see what you earned together.

## Mishaps

- **Bird:** lands above a clean window and soils it after a few seconds. Stand at the window and press F to chase it away. Too late? Then you have to soap and squeegee the splat.
- **Dog:** runs into the street and knocks over one player, who spills half of their water. Jump over it with Space, or send it away by pressing F when it is in front of you. It leaves anyone on a ladder alone.

A yellow sign shows where they are. With more players they come more often. On the admin page you turn them on or off with "Mishaps and surprises", together with the weather, the rush job and the windows that swing open; this applies right away.

## Stones and police

There are piles of stones in the alleys and the courtyard. Press `G` to pick one up and `G` again to throw it; the ring shows where it will land and turns red on a pane. Anyone who breaks a pane is picked up by the police and spends 10 seconds in the cell. It is in the police station across the neighbourhood, with bars facing the street, so everyone can come and watch. This can also happen outside a round. The pane is repaired after 25 seconds; until then nobody can wash that window. The durations are in `shared/stone.ts` (`SENTENCE` and `REPAIR`).

## Computer players

On the admin page you choose 0 to 3 computer players. They fetch their own water, move ladders and wash all windows, a little slower than a human. You can recognise them by the antenna on their cap. They only play when someone is online and make room when there are six friends. Each computer player also adds some dirty windows.

## Rounds

A round takes 10 minutes by default. You set the round time and the amount of dirt on the admin page.

## Controls

WASD or arrow keys: walk. Shift: run. Space: jump. E: use. R: pick up or put down a ladder. F: push or chase away. G: pick up or throw a stone. T: throw a sponge. B: shop at the van. 1: wave. 2: cheer. 3: dance. 4: laugh. Enter: chat. M: sound on or off. Look around: drag with a mouse button held down.

You choose the picture quality on the start screen. "Automatic" starts on high and drops by itself if your computer cannot keep up.

## Project layout

- `shared/`: rules used by both server and client. `street.ts` is the layout of the neighbourhood, `gear.ts` the shop and the earnings, `movement.ts` walking and collisions, `wash.ts` the washing, `ladder.ts` the ladders, `mishap.ts` the bird and the emotes.
- `server/`: access, admin and the game state. `bots.ts` holds the computer players, `mishaps.ts` the bird and the dog, `police.ts` the stones and the police, `route.ts` how they find their way, `events.ts` the surprises, `residents.ts` the residents, `sponges.ts` the sponges, `shop.ts` the cash and `round.ts` the rounds and awards.
- `client/`: what you see in the browser
- `data/`: players, settings, the cash (`shop.json`) and the password (hashed). It contains the players' personal links in readable form, so do not share this folder.

## Settings (environment variables)

- `PORT`: port, 3000 by default
- `HOST`: address the server listens on, only this PC by default
- `DATA_DIR`: another folder for `data/`
- `TRUST_PROXY=1`: only behind your own reverse proxy with https
- `FAKE_LAG_MS`: simulates a slow connection, for example 150

## Checks

`npm.cmd test` and `npm.cmd run typecheck`
