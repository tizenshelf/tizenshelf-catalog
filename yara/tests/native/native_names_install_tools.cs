class Sample
{
    static string Command(string package) { return "0 vd_appinstall " + package; }
    static void Main() { System.Console.WriteLine(Command("app")); }
}
