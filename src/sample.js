const generated = Date.parse('2026-01-15T09:00:00Z');

// Fictional observations in the same format as the public feed.
const points = [
  ['Northern Sumatra, Indonesia', 5.8, 96.14, 3.05, 40.2, 2],
  ['Off the coast of central Chile', 5.2, -74.66, -32.44, 21.4, 7],
  ['Near the east coast of Honshu, Japan', 4.9, 142.64, 37.14, 52.8, 11],
  ['Southern Alaska', 3.6, -150.26, 61.33, 28.4, 16],
  ['Tonga region', 5.4, -174.8, -20.18, 122.3, 22],
  ['Baja California, Mexico', 3.7, -115.9, 31.6, 9.8, 28],
  ['Kermadec Islands, New Zealand', 4.7, -177.98, -30.4, 33.1, 36],
  ['Kuril Islands', 4.4, 153, 46.1, 40.6, 39],
  ['Central Peru', 4.6, -74.76, -11.9, 102.3, 45],
  ['Central California', 2.9, -120.3, 36, 8.9, 49],
  ['Kamchatka Peninsula, Russia', 4.8, 161.7, 53.3, 45.6, 56],
  ['Vanuatu', 5.0, 168.2, -17.4, 35.2, 61],
  ['Oregon, United States', 3.2, -123.6, 43.3, 10.4, 65],
  ['Sulawesi, Indonesia', 4.1, 122.3, -3.1, 102.6, 72],
  ['Guerrero, Mexico', 4.2, -98.6, 16.6, 23.1, 77],
  ['Reykjanes Ridge', 4.5, -29.6, 57.4, 10.2, 81],
  ['Crete, Greece', 3.8, 25.7, 34.8, 26.3, 87],
  ['Northern Papua New Guinea', 4.6, 145.2, -5.3, 64.4, 92],
  ['Taiwan region', 4.1, 122.1, 24.4, 43.2, 98],
  ['South Sandwich Islands region', 4.7, -26.4, -56.9, 41.2, 101],
  ['Northern Chile', 4.2, -69.3, -22.9, 132.1, 107],
  ['Unalaska, Alaska', 3.7, -166.4, 53.2, 16.3, 113],
  ['Northern Mariana Islands', 4.5, 145.6, 18.3, 70.8, 119],
  ['South Island, New Zealand', 3.9, 170.2, -43.9, 12.3, 125],
  ['Western Nevada', 2.7, -117.2, 38.9, 2.3, 132],
  ['Northern Colombia', 4.3, -73.1, 6.8, 158.5, 139],
  ['Mindanao, Philippines', 4.7, 126.7, 7.5, 54.5, 146],
  ['Central Türkiye', 3.7, 36.3, 38.2, 10.0, 154],
  ['Hokkaido, Japan', 4.2, 143.8, 42.3, 53.9, 162],
];

export const sampleFeed = {
  type: 'FeatureCollection',
  metadata: { generated },
  features: points.map(([place, mag, lon, lat, depth, hoursAgo], index) => ({
    id: `demo-${index + 1}`,
    properties: { type: 'earthquake', place, mag, time: generated - hoursAgo * 3_600_000 },
    geometry: { type: 'Point', coordinates: [lon, lat, depth] },
  })),
};
