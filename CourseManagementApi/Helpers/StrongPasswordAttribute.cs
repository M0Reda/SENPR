using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;

namespace CourseManagementApi.Helpers;

/// <summary>
/// Password policy: 8–100 characters with at least one upper-case letter,
/// one lower-case letter, one digit and one symbol.
/// </summary>
[AttributeUsage(AttributeTargets.Property)]
public sealed class StrongPasswordAttribute : ValidationAttribute
{
    public const string Rules =
        "Password must be 8–100 characters and include an upper-case letter, a lower-case letter, a number and a symbol.";

    public StrongPasswordAttribute() : base(Rules) { }

    public override bool IsValid(object? value) => IsStrong(value as string);

    public static bool IsStrong(string? p) =>
        p is { Length: >= 8 and <= 100 }
        && Regex.IsMatch(p, "[A-Z]")
        && Regex.IsMatch(p, "[a-z]")
        && Regex.IsMatch(p, "[0-9]")
        && Regex.IsMatch(p, "[^A-Za-z0-9]");
}
