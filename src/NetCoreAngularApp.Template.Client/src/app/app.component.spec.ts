import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('AppComponent', () => {
  let component: AppComponent;
  let fixture: ComponentFixture<AppComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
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
      {
        date: '2021-10-01',
        temperatureC: 20,
        temperatureF: 68,
        summary: 'Mild',
        location: 'Athens',
      },
      {
        date: '2021-10-02',
        temperatureC: 25,
        temperatureF: 77,
        summary: 'Warm',
        location: 'Athens',
      },
    ];

    component.ngOnInit();

    const req = httpMock.expectOne('/api/weather-forecasts');
    expect(req.request.method).toEqual('GET');
    req.flush({
      items: mockForecasts,
      total: 2,
      pageSize: 10,
      page: 1,
      hasNextPage: false,
    });

    expect(component.forecasts).toEqual(mockForecasts);
  });

  it('should render the location column', () => {
    fixture.detectChanges();

    httpMock.expectOne('/api/weather-forecasts').flush({
      items: [
        {
          date: '2021-10-01',
          temperatureC: 20,
          temperatureF: 68,
          summary: 'Mild',
          location: 'Athens',
        },
      ],
      total: 1,
      pageSize: 10,
      page: 1,
      hasNextPage: false,
    });
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    const headers = Array.from(element.querySelectorAll('th')).map((th) =>
      th.textContent?.trim(),
    );
    const cells = element.querySelectorAll('tbody tr:first-child td');

    expect(headers).toContain('Location');
    expect(cells[cells.length - 1].textContent?.trim()).toBe('Athens');
  });
});
