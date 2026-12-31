// Opens the TV's own debug bridge.
class Sample
{
    static void Main()
    {
        new System.Net.Sockets.TcpClient().Connect(System.Net.IPAddress.Loopback, 26101);
    }
}
