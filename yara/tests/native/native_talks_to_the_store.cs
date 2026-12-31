// Asks the store's service on the TV to do something.
class Sample
{
    static void Main()
    {
        new System.Net.Http.HttpClient().GetStringAsync("http://127.0.0.1:2790/install").Wait();
    }
}
