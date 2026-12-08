using System;
using System.Linq;
using System.Reflection;
using FluentAssertions;
using NetArchTest.Rules;

namespace NetCoreAngularApp.Template.Architecture.Tests;

/// <summary>
/// Enforces docs/standards.md#layer-direction: dependencies point inward only.
/// MSBuild refuses project-reference cycles, but not a type that lands in the wrong layer's
/// namespace or a reference added in the wrong direction; these tests read the compiled assemblies.
/// </summary>
public class LayerDirectionTests
{
    private const string Rule = "docs/standards.md#layer-direction";
    private const string Root = "NetCoreAngularApp.Template";

    private const string Domain = Root + ".Domain";
    private const string Application = Root + ".Application";
    private const string Infrastructure = Root + ".Infrastructure";
    private const string Persistence = Root + ".Persistence";
    private const string Api = Root + ".Api";
    private const string ServiceDefaults = Root + ".ServiceDefaults";
    private const string Migrations = Root + ".Migrations";
    private const string AppHost = Root + ".AppHost";

    private static readonly Assembly DomainAssembly = typeof(global::NetCoreAngularApp.Template.Domain.Common.Results).Assembly;
    private static readonly Assembly ApplicationAssembly = typeof(global::NetCoreAngularApp.Template.Application.DependencyInjection).Assembly;

    [Fact]
    public void Domain_ShouldNotDependOnAnyOtherLayer_WhenCompiled()
    {
        // Act
        var result = Types.InAssembly(DomainAssembly)
            .ShouldNot()
            .HaveDependencyOnAny(Application, Infrastructure, Persistence, Api, ServiceDefaults, Migrations, AppHost)
            .GetResult();

        // Assert
        ShouldHaveNoFailingTypes(result, "Domain depends on nothing");
    }

    [Fact]
    public void Application_ShouldNotDependOnInfrastructureOrPersistence_WhenCompiled()
    {
        // Act
        var result = Types.InAssembly(ApplicationAssembly)
            .ShouldNot()
            .HaveDependencyOnAny(Infrastructure, Persistence)
            .GetResult();

        // Assert
        ShouldHaveNoFailingTypes(
            result,
            "no Application type references Infrastructure or Persistence; Application reaches the database only through IApplicationDbContext");
    }

    [Fact]
    public void Application_ShouldNotDependOnOuterLayers_WhenCompiled()
    {
        // Act
        var result = Types.InAssembly(ApplicationAssembly)
            .ShouldNot()
            .HaveDependencyOnAny(Api, ServiceDefaults, Migrations, AppHost)
            .GetResult();

        // Assert
        ShouldHaveNoFailingTypes(result, "Application depends on Domain only");
    }

    [Theory]
    [InlineData("Domain")]
    [InlineData("Application")]
    public void Types_ShouldResideInTheirLayerNamespace_WhenCompiled(string layer)
    {
        // Arrange
        var layerNamespace = $"{Root}.{layer}";
        var assembly = Assembly.Load(layerNamespace);

        // Act
        var result = Types.InAssembly(assembly)
            .Should()
            .ResideInNamespace(layerNamespace)
            .GetResult();

        // Assert
        ShouldHaveNoFailingTypes(
            result,
            $"every type in the {layer} project lives under {layerNamespace}, so a type cannot hide another layer's code inside it");
    }

    [Theory]
    [InlineData("Domain", null)]
    [InlineData("Application", Domain)]
    public void Assembly_ShouldReferenceOnlyInnerProjects_WhenCompiled(string layer, string? allowedProject)
    {
        // Arrange
        var assembly = Assembly.Load($"{Root}.{layer}");
        string[] allowed = allowedProject is null ? [] : [allowedProject];

        // Act
        var projectReferences = assembly.GetReferencedAssemblies()
            .Select(reference => reference.Name ?? string.Empty)
            .Where(name => name.StartsWith(Root + ".", StringComparison.Ordinal))
            .ToArray();

        // Assert
        projectReferences.Should().BeSubsetOf(
            allowed,
            "{0}: the {1} project may reference only inner layers",
            Rule,
            layer);
    }

    private static void ShouldHaveNoFailingTypes(NetArchTest.Rules.TestResult result, string requirement)
    {
        var failingTypes = result.FailingTypeNames ?? [];

        failingTypes.Should().BeEmpty("{0}: {1}", Rule, requirement);
    }
}
