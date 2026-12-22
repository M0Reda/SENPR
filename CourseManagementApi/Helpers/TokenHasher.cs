using System.Security.Cryptography;
using System.Text;

namespace CourseManagementApi.Helpers;

/// <summary>Refresh tokens are stored as SHA-256 hashes so a database leak does not expose live tokens.</summary>
public static class TokenHasher
{
    public static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
