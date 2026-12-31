// No rule may match: a server of its own on the TV, and a word that only looks like an install tool.
class Sample
{
    static void Main()
    {
        new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 8080).Start();
        System.Console.WriteLine("Installed. The file system is full.");
    }
}
