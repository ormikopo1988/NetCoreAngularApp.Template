import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('AppComponent', () => {
  let component: AppComponent;
  let fixture: ComponentFixture<AppComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [AppComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AppComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the app', () => {
    expect(component).toBeTruthy();
  });

  it('should retrieve weather forecasts from the server', () => {
    const mockForecasts = [
      { date: '2021-10-01', temperatureC: 20, temperatureF: 68, summary: 'Mild' },
      { date: '2021-10-02', temperatureC: 25, temperatureF: 77, summary: 'Warm' },
    ];

    component.ngOnInit();

    const req = httpMock.expectOne('/api/weather-forecasts');
    expect(req.request.method).toEqual('GET');
    req.flush({ items: mockForecasts, total: 2, pageSize: 10, page: 1, hasNextPage: false });

    expect(component.forecasts).toEqual(mockForecasts);
  });

  it('should show the loading message until the forecasts arrive', () => {
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).toContain('Loading...');
    expect(element.querySelector('table')).toBeNull();

    httpMock.expectOne('/api/weather-forecasts').flush({
      items: [],
      total: 0,
      pageSize: 10,
      page: 1,
      hasNextPage: false,
    });
  });

  it('should render one table row per forecast once they arrive', () => {
    const mockForecasts = [
      { date: '2021-10-01', temperatureC: 20, temperatureF: 68, summary: 'Mild' },
      { date: '2021-10-02', temperatureC: 25, temperatureF: 77, summary: 'Warm' },
    ];
    fixture.detectChanges();

    httpMock
      .expectOne('/api/weather-forecasts')
      .flush({ items: mockForecasts, total: 2, pageSize: 10, page: 1, hasNextPage: false });
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).not.toContain('Loading...');
    expect(element.querySelectorAll('tbody tr').length).toBe(2);
  });

  it('should show the error and a retry button when the request fails', () => {
    spyOn(console, 'error');
    fixture.detectChanges();

    httpMock
      .expectOne('/api/weather-forecasts')
      .flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).not.toContain('Loading...');
    expect(element.textContent).toContain('Could not load the forecasts.');
    expect(element.querySelector('button')?.textContent).toContain('Try again');
  });

  it('should request again on "Try again" and show the table on success', () => {
    spyOn(console, 'error');
    fixture.detectChanges();
    httpMock
      .expectOne('/api/weather-forecasts')
      .flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelector('button')!.click();
    httpMock.expectOne('/api/weather-forecasts').flush({
      items: [{ date: '2021-10-01', temperatureC: 20, temperatureF: 68, summary: 'Mild' }],
      total: 1,
      pageSize: 10,
      page: 1,
      hasNextPage: false,
    });
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).not.toContain('Could not load the forecasts.');
    expect(element.querySelectorAll('tbody tr').length).toBe(1);
  });
});
