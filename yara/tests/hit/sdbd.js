// A test fixture: an app that speaks the debug bridge protocol to relaunch another app.
var net = require("net");
var socket = net.connect(26101, "127.0.0.1");
socket.write(packet("CNXN", "host::features=shell_v2"));
socket.write(packet("OPEN", "shell:" + "0 debug " + target));
