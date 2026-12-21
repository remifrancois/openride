import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { usePreferences } from '@/app/preferences';
import { CompatibilityView } from '@/devices/CompatibilityView';
import { DevicesView } from '@/devices/DevicesView';
import { AppShell } from '@/app/AppShell';
import { ActivitiesView } from '@/activities/ActivitiesView';
import { ActivityDetailView } from '@/activities/ActivityDetailView';
import { SegmentsView } from '@/segments/SegmentsView';
import { useRiderStore } from '@/rider/rider-store';
import { getRepository } from '@/models/repository';
import { useRaceStore } from '@/multiplayer/race-store';
import { useWorkoutStore } from '@/workouts/workout-store';
import { listEfforts } from '@/segments/segment-store';
import { useRideStore } from './ride-store';
import { RidePlayer } from './RidePlayer';

const state = useRideStore.getState;
const repo = getRepository(useRiderStore.getState().user.id);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
async function click(name: string | RegExp) {
  await act(async () => { fireEvent.click(button(name)); });
}
async function tick(ms: number) {
  await act(async () => { vi.advanceTimersByTime(ms); });
}

beforeEach(async () => {
  localStorage.clear();
  usePreferences.setState({ language: 'en', theme: 'dark' });
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
  state().setUseMock(true);
  state().setDemoPower(null);
  useRideStore.setState({ course: null });
  await act(async () => {
    render(<StrictMode>
      <MemoryRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<RidePlayer />} />
            <Route path="devices" element={<DevicesView />} />
            <Route path="compatibility" element={<CompatibilityView />} />
            <Route path="segments" element={<SegmentsView />} />
            <Route path="activities" element={<ActivitiesView />} />
            <Route path="activities/:id" element={<ActivityDetailView />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </StrictMode>);
  });
});

afterEach(async () => {
  cleanup();
  state().reset();
  useWorkoutStore.getState().clear();
  useRaceStore.getState().leaveRace();
  await state().disconnectTrainer();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('ride screen', () => {
  it('switches languages and themes during a ride without resetting it', async () => {
    await click('Switch to light mode');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('openride-theme')).toBe('light');
    await click('Start ride');
    await tick(4400);
    const distance = state().rideState.distanceM;
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'fr' } });
    expect(document.documentElement.lang).toBe('fr');
    expect(localStorage.getItem('openride-language')).toBe('fr');
    expect(screen.getByText('Puissance moy.')).toBeTruthy();
    expect(screen.getByText('Home trainer déconnecté')).toBeTruthy();
    await click('Passer en mode sombre');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await tick(2800);
    expect(state().rideState.distanceM).toBeGreaterThan(distance);
    await click('Terminer et enregistrer');
    expect(screen.getByText('Sortie enregistrée')).toBeTruthy();
    await click('Nouvelle sortie');
    expect(button('Démarrer')).toBeTruthy();
    await click('Connecter mes appareils');
    expect(screen.getByText('Capteur de puissance')).toBeTruthy();
    await click('Terminé');
    fireEvent.click(screen.getByRole('link', { name: 'Appareils' }));
    expect(screen.getByText('Aucun appareil connecté')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Marque ou modèle…')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Compatibilité des appareils' }));
    expect(screen.getByRole('heading', { name: 'Compatibilité des appareils' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Marque ou modèle…')).toBeTruthy();
    expect(screen.getByText('Pilotage du home trainer par clé ANT+ et WebUSB.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Langue'), { target: { value: 'en' } });
    expect(screen.getByText('Device compatibility')).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
  });

  it('shows the default name in French without persisting it as a new name', async () => {
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'fr' } });
    await click('Profil cycliste');
    expect((screen.getByLabelText('Nom affiché') as HTMLInputElement).value).toBe('Cycliste');
    await click('Enregistrer le profil');
    expect(useRiderStore.getState().user.name).toBe('Rider');
    fireEvent.change(screen.getByLabelText('Langue'), { target: { value: 'en' } });
    expect(screen.getByText('Rider')).toBeTruthy();
  });

  it('reports the trainer independently of power meters and simulated devices', async () => {
    const status = () => document.getElementById('trainer-status')?.textContent;
    expect(status()).toBe('Trainer disconnected');
    await click('Connect my devices');
    expect(screen.getByText('Smart trainer')).toBeTruthy();
    await click('Done');
    act(() => useRideStore.setState({
      useMock: false, sensors: [{ id: 'm', name: 'Pedals', status: 'connected', kind: 'power-meter' }],
    }));
    expect(status()).toBe('Trainer disconnected');
    act(() => useRideStore.setState({ connectingPlugin: 'ftms-trainer' }));
    expect(status()).toBe('Connecting trainer…');
    act(() => useRideStore.setState({ connection: 'connected', trainerName: 'KICKR CORE', connectingPlugin: null }));
    expect(status()).toBe('Trainer connected · KICKR CORE');
    act(() => useRideStore.setState({ connection: 'reconnecting' }));
    expect(status()).toBe('Reconnecting trainer…');
    act(() => useRideStore.setState({ connection: 'failed' }));
    expect(status()).toBe('Trainer connection failed');
    act(() => useRideStore.setState({ connection: 'idle', trainerName: null, sensors: [], useMock: true }));
    await click('Start ride');
    expect(state().connection).toBe('connected');
    expect(status()).toBe('Trainer disconnected');
  });

  it('starts on a real road, pauses when leaving, and retries a failed manual save', async () => {
    expect(state().routeId).toBe('alpe');
    expect(state().elevationGainM).toBeGreaterThan(1000);
    expect(screen.getByRole('img', { name: 'Course map' })).toBeTruthy();
    await click('Start ride');
    await tick(8100);
    expect(state().rideState.distanceM).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('link', { name: 'Activities' }));
    expect(state().rideState.status).toBe('paused');
    const before = state().rideState.distanceM;
    await tick(3000);
    expect(state().rideState.distanceM).toBe(before);
    fireEvent.click(screen.getByRole('link', { name: 'Ride' }));
    await click('Resume');
    await tick(2600);
    vi.spyOn(repo, 'saveActivity').mockRejectedValueOnce(new Error('Quota exceeded'));
    await click('Finish & save');
    expect(screen.getByRole('alert').textContent).toContain('Quota');
    const a = state().lastActivity!;
    expect(a.routeCoords).toHaveLength(a.samples.length);
    expect(a.routeCoords.length).toBeLessThan(state().routeCoords.length);
    expect(button('FIT')).toBeTruthy();
    await click('Retry save');
    expect(screen.getByText('Ride saved')).toBeTruthy();
    expect(repo.listActivities().map(row => row.id)).toEqual([a.id]);
    fireEvent.click(screen.getByRole('link', { name: 'Activities' }));
    expect(screen.getByRole('link', { name: a.title }).getAttribute('href')).toBe('/activities/' + a.id);
    await click('Preview ' + a.title);
    expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'Route trace' })).toBeTruthy();
    await click('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
    await click('Preview ' + a.title);
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'View activity' })); });
    expect(screen.getByRole('img', { name: 'Route trace' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Ride' }));
    await click('New ride');
    expect(state().rideState.status).toBe('idle');
  });

  it('runs a full race on Maas Sprint and separates the demo result and ghost', async () => {
    await click('Just ride');
    await click(/^Maas Sprint/);
    await click(/Competition/);
    await click('Race local pacers');
    await click('Done');
    await click('Start race');
    await tick(10000);
    await click('Pause');
    const positions = useRaceStore.getState().peers.map(p => p.distanceM);
    expect(positions.length).toBeGreaterThan(0);
    await tick(3000);
    expect(useRaceStore.getState().peers.map(p => p.distanceM)).toEqual(positions);
    await click('Resume');
    await tick(360_000);
    expect(screen.getByText('Ride saved')).toBeTruthy();
    expect(state().lastActivity?.raceResult?.kind).toBe('local');
    expect(listEfforts('maas-sprint')).toHaveLength(1);
    await click('New ride');
    await click(/Competition/);
    expect(screen.getByRole('checkbox', { name: /Chase ghost/ })).toBeTruthy();
    await click('Done');
    fireEvent.click(screen.getByRole('link', { name: 'Segments' }));
    expect(screen.getByText('My efforts (1)')).toBeTruthy();
    await click('Sensor rides');
    expect(screen.queryByText('My efforts (1)')).toBeNull();
  });

  it('keeps device selection explicit and exposes workout targets from the setup dock', async () => {
    await click(/Power source/);
    await click('My devices');
    expect(within(screen.getByRole('dialog')).getByText('Find Bluetooth device')).toBeTruthy();
    await click('Done');
    await click('Pair device');
    expect(state().rideState.status).toBe('idle');
    await click('Demo power');
    await click('Done');
    await click(/Training/);
    await click(/Endurance 20/);
    await click('Done');
    expect(state().routeLoop).toBe(true);
    await click('Start ride');
    await tick(4500);
    expect(state().workoutTargetW).toBeGreaterThan(0);
    expect(state().rideState.powerW).toBeGreaterThan(0);
    await click('Finish & save');
    await click('New ride');
    expect(state().routeLoop).toBe(false);
    expect(useWorkoutStore.getState().armed).toBe(false);
  });

  it('shares custom timed segments between two riders while keeping their histories and FTP separate', async () => {
    const first = useRiderStore.getState().user.id;
    await click('Just ride');
    await click(/^Maas Sprint/);
    await click(/Competition/);
    await click('Create segment');
    fireEvent.change(screen.getByLabelText('Segment name'), { target: { value: 'Riverside dash' } });
    fireEvent.change(screen.getByLabelText('Finish (m)'), { target: { value: '65' } });
    await click('Save segment');
    expect(screen.getByText('Riverside dash')).toBeTruthy();
    await click('Done');
    const ride = async () => {
      await click('Start ride');
      await tick(20000);
      await click('Finish & save');
      await click('New ride');
    };
    await ride();
    await click('Rider profile');
    fireEvent.change(screen.getByLabelText('Local rider'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('New rider name'), { target: { value: 'Rider B' } });
    await click('Create rider');
    const second = useRiderStore.getState().user.id;
    expect(second).not.toBe(first);
    expect(getRepository(second).listActivities()).toHaveLength(0);
    await click('Rider profile');
    fireEvent.change(screen.getByLabelText(/Functional threshold/), { target: { value: '310' } });
    await click('Save profile');
    expect(state().ftpWatts).toBe(310);
    await ride();
    await click('Rider profile');
    fireEvent.change(screen.getByLabelText('Local rider'), { target: { value: first } });
    await click('Switch rider');
    expect(state().ftpWatts).toBe(220);
    expect(getRepository(first).listActivities()).toHaveLength(1);
    expect(getRepository(second).listActivities()).toHaveLength(1);
    const id = state().segments.find(s => s.name === 'Riverside dash')!.id;
    expect(listEfforts(id).map(e => e.userId)).toEqual([first, second]);
    fireEvent.click(screen.getByRole('link', { name: 'Segments' }));
    expect(screen.getByText('Riverside dash')).toBeTruthy();
    expect(screen.getByText('Rider B')).toBeTruthy();
    expect(screen.getByText('My efforts (1)')).toBeTruthy();
  });

  it('filters suggestions by country, category and road, then loads the selected course', async () => {
    fireEvent.click(screen.getByRole('link', { name: 'Segments' }));
    expect(screen.getByRole('heading', { name: 'Suggested segments' })).toBeTruthy();
    await click(/^France/);
    expect(screen.queryByRole('button', { name: /^Maas Sprint/ })).toBeNull();
    await click(/^Sprint$/i);
    await click(/Lakeside kilometre/);
    expect(screen.getByRole('heading', { name: 'Lakeside kilometre' })).toBeTruthy();
    await click('Back to results');
    await click('Clear filters');
    fireEvent.change(screen.getByLabelText('Search segments'), { target: { value: 'isere' } });
    expect(button(/^Alpe d’Huez/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Lac d/ })).toBeNull();
    await click(/^Netherlands/);
    await click(/^Maas Sprint/);
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: /Ride route/ })); });
    expect(state().routeId).toBe('rotterdam');
  });

  it('shows streets for new and saved GPX files without sending the track to a routing or elevation API', async () => {
    await click('Add route');
    const file = {
      name: 'riverside.gpx', size: 200,
      text: async () => '<gpx><trk><name>River Road</name><trkseg><trkpt lat="47" lon="4"><ele>200</ele></trkpt>' +
        '<trkpt lat="47.01" lon="4"><ele>240</ele></trkpt></trkseg></trk></gpx>',
    };
    vi.mocked(fetch).mockClear();
    await act(async () => { fireEvent.change(screen.getByLabelText('GPX file'), { target: { files: [file] } }); });
    expect(state().routeName).toBe('River Road');
    expect(state().elevationGainM).toBe(40);
    expect(fetch).not.toHaveBeenCalled();
    expect(button('Streets').getAttribute('aria-pressed')).toBe('true');
    await click('Trace');
    expect(button('Trace').getAttribute('aria-pressed')).toBe('true');
    await click('Just ride');
    await click(/^Central Park Loop/);
    expect(button('Terrain').getAttribute('aria-pressed')).toBe('true');
    await click(/^My routes/);
    await click(/^River Road/);
    expect(state().routeName).toBe('River Road');
    expect(repo.listRoutes()).toHaveLength(1);
    expect(button('Streets').getAttribute('aria-pressed')).toBe('true');
    act(() => { window.dispatchEvent(new Event('offline')); });
    expect(button('Trace').getAttribute('aria-pressed')).toBe('true');
    await click('Street map unavailable · Retry');
    expect(button('Streets').getAttribute('aria-pressed')).toBe('true');
  });
});
