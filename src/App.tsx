import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { AppShell } from '@/app/AppShell';
import { RidePlayer } from '@/player/RidePlayer';
import { CompatibilityView } from '@/devices/CompatibilityView';
import { DevicesView } from '@/devices/DevicesView';
import { SegmentsView } from '@/segments/SegmentsView';
import { ActivitiesView } from '@/activities/ActivitiesView';
import { ActivityDetailView } from '@/activities/ActivityDetailView';

const ItineraryView = lazy(() => import('@/itinerary/ItineraryView'));

// Local-first: no sign-in, no route guards. The rider identity is provisioned
// on first launch (src/rider/rider-store.ts) and all data stays on-device.
const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: <RidePlayer /> },
      { path: 'itinerary', element: <Suspense fallback={<progress aria-label="OpenRide" />}><ItineraryView /></Suspense> },
      { path: 'devices', element: <DevicesView /> },
      { path: 'compatibility', element: <CompatibilityView /> },
      { path: 'segments', element: <SegmentsView /> },
      { path: 'activities', element: <ActivitiesView /> },
      { path: 'activities/:id', element: <ActivityDetailView /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
