import { hrAxis, speedAxis } from './HistoryCharts';

describe('speedAxis', () => {
  it('uses 0.2 km/h steps around a single speed', () => {
    expect(speedAxis([11, 11, 11])).toEqual({ domain: [10.8, 11.2], ticks: [10.8, 11, 11.2] });
  });
  it('picks a step that fits the range', () => {
    expect(speedAxis([6.8, 7.3]).ticks).toEqual([6.6, 6.8, 7, 7.2, 7.4]);
    expect(speedAxis([10.5, 12]).ticks).toEqual([10, 10.5, 11, 11.5, 12, 12.5]);
    expect(speedAxis([7, 11]).ticks).toEqual([6, 7, 8, 9, 10, 11, 12]);
  });
});

describe('hrAxis', () => {
  it('uses 5 bpm steps and keeps the easy cap in view', () => {
    expect(hrAxis([140, 148], 150).ticks).toEqual([135, 140, 145, 150, 155]);
    expect(hrAxis([120, 160], 150).ticks).toEqual([110, 120, 130, 140, 150, 160, 170]);
  });
});
