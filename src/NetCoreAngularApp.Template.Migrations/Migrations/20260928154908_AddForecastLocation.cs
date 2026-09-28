using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NetCoreAngularApp.Template.Migrations.Migrations
{
    /// <inheritdoc />
    public partial class AddForecastLocation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "fetched_at",
                table: "weather_forecasts",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "location",
                table: "weather_forecasts",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "location_query",
                table: "weather_forecasts",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "utc_offset_seconds",
                table: "weather_forecasts",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_weather_forecasts_location_query_date",
                table: "weather_forecasts",
                columns: new[] { "location_query", "date" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_weather_forecasts_location_query_date",
                table: "weather_forecasts");

            migrationBuilder.DropColumn(
                name: "fetched_at",
                table: "weather_forecasts");

            migrationBuilder.DropColumn(
                name: "location",
                table: "weather_forecasts");

            migrationBuilder.DropColumn(
                name: "location_query",
                table: "weather_forecasts");

            migrationBuilder.DropColumn(
                name: "utc_offset_seconds",
                table: "weather_forecasts");
        }
    }
}
