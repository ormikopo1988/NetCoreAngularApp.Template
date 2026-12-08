using System.Reflection;
using FluentAssertions;
using NetArchTest.Rules;

namespace NetCoreAngularApp.Template.Architecture.Tests;

/// <summary>
/// Enforces docs/standards.md#errors-travel-as-results: errors leave Application as IResult&lt;T&gt;
/// and only the Api layer turns them into HTTP responses, so Application holds no ASP.NET Core types.
/// Reads IL: a const such as StatusCodes.Status404NotFound is inlined at compile time and leaves no reference.
/// </summary>
public class ErrorsTravelAsResultsTests
{
    private const string Rule = "docs/standards.md#errors-travel-as-results";
    private const string AspNetCore = "Microsoft.AspNetCore";

    // The assembly is named after its root namespace, as in LayerDirectionTests.
    private static readonly Assembly ApplicationAssembly = Assembly.Load("NetCoreAngularApp.Template.Application");

    [Fact]
    public void Application_ShouldNotDependOnAspNetCore_WhenCompiled()
    {
        // Act
        var result = Types.InAssembly(ApplicationAssembly)
            .ShouldNot()
            .HaveDependencyOn(AspNetCore)
            .GetResult();

        // Assert
        var failingTypes = result.FailingTypeNames ?? [];
        failingTypes.Should().BeEmpty(
            "{0}: no Application type references ASP.NET Core; Application returns IResult<T> and the Api layer maps it to HTTP",
            Rule);
    }
}
