import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchTransitVehicles } from './transitApi';

const stubFeed = (position: Record<string, unknown>) => {
  const body = {
    header: {},
    entity: [
      {
        id: 'vehicle-1',
        vehicle: {
          trip: { routeId: '501' },
          position: { latitude: 35.227, longitude: -80.843, ...position },
          timestamp: '1700000000',
        },
      },
    ],
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));
};

afterEach(() => vi.unstubAllGlobals());

describe('fetchTransitVehicles', () => {
  it.each([0, 87.5, 359])('keeps a numeric bearing of %s', async bearing => {
    stubFeed({ bearing });
    const [vehicle] = await fetchTransitVehicles();
    expect(vehicle.bearing).toBe(bearing);
  });

  it('leaves bearing undefined when the feed omits it', async () => {
    stubFeed({});
    const [vehicle] = await fetchTransitVehicles();
    expect(vehicle.bearing).toBeUndefined();
  });

  it.each([
    ['markup', '0deg)"></div><style>body{display:none}</style><div style="'],
    ['a numeric string', '90'],
    ['an array', ['0deg)"><b>x</b>']],
    ['an object', { deg: 90 }],
    ['null', null],
  ])('drops a bearing that is %s but keeps the vehicle', async (_kind, bearing) => {
    stubFeed({ bearing });
    const vehicles = await fetchTransitVehicles();
    expect(vehicles).toHaveLength(1);
    expect(vehicles[0]).toMatchObject({ id: 'vehicle-1', lat: 35.227, lng: -80.843 });
    expect(vehicles[0].bearing).toBeUndefined();
  });
});
