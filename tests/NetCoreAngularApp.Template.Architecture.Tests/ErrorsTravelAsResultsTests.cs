using System.Reflection;
using FluentAssertions;
using NetArchTest.Rules;

namespace NetCoreAngularApp.Template.Architecture.Tests;

/// <summary>
/// Enforces docs/standards.md#errors-travel-as-results: errors leave Application as IResult&lt;T&gt;
/// and only the Api layer turns them into HTTP responses, so Domain and Application hold no ASP.NET Core types.
/// Reads IL: a const such as StatusCodes.Status404NotFound is inlined at compile time and leaves no reference.
/// </summary>
public class ErrorsTravelAsResultsTests
{
    private const string Rule = "docs/standards.md#errors-travel-as-results";
    private const string AspNetCore = "Microsoft.AspNetCore";
    private const string Root = "NetCoreAngularApp.Template";

    [Theory]
    [InlineData(Root + ".Domain")]
    [InlineData(Root + ".Application")]
    public void Layer_ShouldNotDependOnAspNetCore_WhenCompiled(string layer)
    {
        // Arrange
        // Each layer's assembly is named after its root namespace, as in LayerDirectionTests.
        var assembly = Assembly.Load(layer);

        // Act
        var result = Types.InAssembly(assembly)
            .ShouldNot()
            .HaveDependencyOn(AspNetCore)
            .GetResult();

        // Assert
        var failingTypes = result.FailingTypeNames ?? [];
        failingTypes.Should().BeEmpty(
            "{0}: no {1} type references ASP.NET Core; Application returns IResult<T> and the Api layer maps it to HTTP",
            Rule,
            layer);
    }
}
