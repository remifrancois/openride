/**
 * Component tests (item 7 of the player deep dive): the HUD and the elevation
 * profile rendered against real store state.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Hud } from '@/hud/Hud';
import { ElevationProfile } from '@/player/components/ElevationProfile';
import { useRideStore } from '@/player/ride-store';
import { useWorkoutStore } from '@/workouts/workout-store';
import type { RideState } from '@/ride-engine/types';

function rideState(patch: Partial<RideState> = {}): RideState {
  return {
    status: 'riding',
    elapsedMs: 125_000,
    movingTimeMs: 120_000,
    autoPaused: false,
    distanceM: 2_500,
    position: { lat: 0, lon: 0 },
    speedKmh: 32.4,
    gradePercent: 4.2,
    powerW: 240,
    avgPowerW: 218,
    cadenceRpm: 90,
    heartRateBpm: 152,
    laps: 0,
    ...patch,
  };
}

afterEach(() => {
  cleanup();
  useWorkoutStore.setState({ armed: false, targetW: null });
});

describe('Hud', () => {
  it('renders live metrics including W/kg, avg power and moving time', () => {
    useRideStore.setState({ rideState: rideState() });
    render(<Hud />);
    expect(screen.getByText('240')).toBeTruthy(); // power
    expect(screen.getByText('218')).toBeTruthy(); // avg power
    expect(screen.getByText('3.2 W/kg')).toBeTruthy(); // 240 / 75 kg
    expect(screen.getByText('02:00')).toBeTruthy(); // moving time
    expect(screen.getByText('elapsed 02:05')).toBeTruthy();
    expect(screen.getByText('4.2')).toBeTruthy(); // grade
  });

  it('shows the auto-pause badge at standstill', () => {
    useRideStore.setState({ rideState: rideState({ autoPaused: true }) });
    render(<Hud />);
    expect(screen.getByText(/auto-paused/i)).toBeTruthy();
  });

  it('shows the workout ERG target when a workout is armed', () => {
    useRideStore.setState({ rideState: rideState() });
    useWorkoutStore.setState({ armed: true, targetW: 260, stepLabel: 'Sweet spot 1', stepRemainingSec: 90 });
    render(<Hud />);
    expect(screen.getByText('260 W')).toBeTruthy();
    expect(screen.getByText('Sweet spot 1')).toBeTruthy();
  });
});

describe('ElevationProfile', () => {
  it('renders nothing without a route', () => {
    useRideStore.setState({ routeProfile: [], totalDistanceM: 0 });
    const { container } = render(<ElevationProfile />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the profile with progress once a route is loaded', () => {
    useRideStore.setState({
      routeProfile: [
        [0, 100],
        [5_000, 400],
        [10_000, 250],
      ],
      totalDistanceM: 10_000,
      rideState: rideState({ distanceM: 5_000 }),
    });
    render(<ElevationProfile />);
    expect(screen.getByRole('img', { name: /elevation profile/i })).toBeTruthy();
    expect(screen.getByText('5.0 / 10.0 km')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
  });
});
