# Spécification d'intégration — Couche Ride / Course

> **Destinataire : agent codeur.** Second cahier des charges autoportant, complémentaire de `trainer-integration-spec.md`. Il décrit le **Ride Engine** : le moteur qui transforme une puissance mesurée + un parcours OpenStreetMap en un avatar qui se déplace sur la carte 2D, et qui pilote la résistance du home-trainer en mode SIM. Respecte les contrats d'interface et branche-toi sur le domaine `TrainerDevice` défini dans le document 1. La section *Backlog* définit les tâches et les critères de « terminé ».

---

## 0. Où cette couche se situe

```
Ride Engine  ←── ce document
   ├─ consomme : TrainerDevice.onTelemetry (puissance/cadence)   [doc 1, §3]
   ├─ consomme : PowerSource externes (pédales CPS)              [doc 1, §8]
   ├─ produit  : SimulationParams -> TrainerDevice.setSimulation [doc 1, §5.2]
   └─ produit  : RideState (position, vitesse, pente) -> App/carte
```

Rappel du principe pivot (doc 1, §0.4) : **le trainer mesure et résiste ; c'est le Ride Engine qui calcule la vitesse de l'avatar** à partir de la puissance. Un même effort produit la même vitesse quel que soit le matériel.

---

## 1. Périmètre

**Dans le périmètre :**
- Modèle physique cycliste (calcul de la vitesse depuis la puissance, avec pente/roulement/aéro).
- Gestion de la polyligne OSM : paramétrage par abscisse curviligne, avancée de l'avatar, interpolation de position.
- Profil d'altitude : échantillonnage, lissage, dérivation de la pente propre (le DEM brut est ailleurs, voir §5).
- Arbitrage des sources de puissance (trainer vs capteur de pédales vs repli).
- Boucle de course, machine à états, cadences de rafraîchissement.

**Hors périmètre (interfaces respectées, implémentation ailleurs) :**
- Récupération des tuiles DEM / requêtes réseau d'altitude (§5 donne le contrat consommé).
- Rendu carte/HUD, avatars des autres coureurs, multijoueur.
- Import GPX/Strava du tracé (fournit une liste de points en entrée).

---

## 2. Modèle de domaine (TypeScript, contrats normatifs)

```ts
export interface GeoPoint { lat: number; lon: number; }

export interface RouteVertex extends GeoPoint {
  distanceM: number;    // abscisse curviligne cumulée depuis le départ (m)
  elevationM: number;   // altitude LISSÉE (m) — voir §5
}

export interface Route {
  readonly vertices: RouteVertex[];
  readonly totalDistanceM: number;
  readonly loop: boolean;              // parcours bouclé ?
  positionAt(distanceM: number): GeoPoint;   // interpolation lat/lon
  gradeAt(distanceM: number): number;        // pente lissée, en % (clampée)
}

export interface RiderProfile {
  riderWeightKg: number;
  bikeWeightKg: number;
  crr: number;            // coeff. de roulement (Coefficient of Rolling Resistance), déf. 0.004
  cdA: number;            // aire frontale × coeff. de traînée (m²), déf. 0.42
  drivetrainEff: number;  // rendement transmission, déf. 0.976
}

export type PowerSourceKind = 'trainer' | 'power-meter';

export interface PowerSample { watts: number; timestamp: number; }

export interface PowerSource {
  readonly id: string;
  readonly kind: PowerSourceKind;
  latest(): PowerSample | null;
}

export interface PowerArbiter {
  register(src: PowerSource): void;
  unregister(id: string): void;
  /** puissance retenue à l'instant `now`, après priorité + péremption + lissage. */
  currentW(now: number): number;
  activeSourceId(now: number): string | null;
}

export type RideStatus = 'idle' | 'riding' | 'paused' | 'finished';

export interface RideState {
  status: RideStatus;
  elapsedMs: number;
  distanceM: number;      // abscisse de l'avatar sur le parcours
  position: GeoPoint;     // lat/lon interpolés
  speedKmh: number;       // vitesse calculée (avatar)
  gradePercent: number;   // pente courante
  powerW: number;         // puissance retenue par l'arbitre
  cadenceRpm?: number;
}

export type Unsubscribe = () => void;

export interface RideEngine {
  loadRoute(r: Route): void;
  setRider(p: RiderProfile): void;
  attachPowerArbiter(a: PowerArbiter): void;
  /** callback appelé quand une nouvelle pente doit être poussée au trainer. */
  onSimulation(cb: (p: SimulationParams) => void): Unsubscribe; // SimulationParams: doc 1, §3
  start(): void; pause(): void; resume(): void; reset(): void;
  /** avance la physique d'un pas de temps ; retourne le nouvel état. */
  tick(dtMs: number): RideState;
  onState(cb: (s: RideState) => void): Unsubscribe;
}
```

---

## 3. Physique — de la puissance à la vitesse

### 3.1 Modèle dynamique (recommandé)

**Ne PAS résoudre l'état stationnaire à chaque tick.** Intégrer l'équation du mouvement de Newton : c'est ce qui gère correctement les descentes, l'inertie, l'accélération et le roue-libre — indispensable pour une sensation « Zwift-like ».

À chaque pas `dt` (en secondes) :

```
m   = riderWeightKg + bikeWeightKg          // masse totale (kg)
g   = 9.8067                                 // gravité (m/s²)
rho = 1.225                                  // densité de l'air (kg/m³) ; ajustable par l'altitude
θ   = atan(gradePercent / 100)               // angle de la pente (rad)

// Force propulsive depuis la puissance mesurée (W -> N), avec garde anti-singularité à v→0
P_roue = powerW * drivetrainEff
F_prop = (v > V_EPS) ? (P_roue / v) : (P_roue / V_EPS)   // V_EPS ≈ 0.5 m/s

// Forces résistives
F_grav = m * g * sin(θ)                       // NÉGATIVE en descente (moteur gravitaire)
F_roul = crr * m * g * cos(θ)
F_aero = 0.5 * rho * cdA * (v + windSpeedMps)^2 * sign(v + windSpeedMps)

// Accélération et intégration (Euler semi-implicite)
a = (F_prop - F_grav - F_roul - F_aero) / m
v = max(0, v + a * dt)                         // pas de marche arrière
distanceM += v * dt
```

Notes :
- **V_EPS** évite la division par zéro au démarrage ; au-dessus, `F_prop = P/v` est exact.
- En **descente**, `F_grav` devient négatif : l'avatar accélère même à puissance nulle, jusqu'à l'équilibre aéro. Comportement voulu.
- **Roue-libre** (puissance nulle) : `F_prop = 0`, la physique gère seule décélération ou accélération gravitaire.
- Lisser légèrement `gradePercent` dans le temps (voir §5) pour éviter des à-coups d'accélération.

### 3.2 Constantes par défaut

| Paramètre | Défaut | Remarque |
|---|---|---|
| `crr` | 0.004 | asphalte/pneu route ; exposer un preset gravel ≈ 0.008 |
| `cdA` | 0.42 m² | position mains sur les cocottes ; ~0.30 en aéro |
| `drivetrainEff` | 0.976 | pertes transmission |
| `rho` | 1.225 | niveau de la mer, 15 °C |
| pas physique | 100 ms (10 Hz) | découplé du rendu (voir §7) |

### 3.3 Puissance mesurée : crank vs roue
Un capteur de pédales mesure la puissance au **pédalier** (avant pertes) ; un trainer direct-drive mesure ~à la **roue**. Le `drivetrainEff` ne s'applique idéalement qu'à la puissance pédalier. En v1, appliquer un `drivetrainEff` unique est acceptable ; documenter l'approximation et rendre le coefficient configurable par source.

---

## 4. Polyligne OSM — paramétrage et avancée

### 4.1 Construction de la Route
Entrée : liste ordonnée de `GeoPoint` (issue d'un tracé OSM, d'un GPX importé, etc.).

1. **Distances cumulées** : distance haversine entre points consécutifs → `distanceM` de chaque vertex.
2. **Rééchantillonnage uniforme** (fortement conseillé) : les tracés OSM ont un pas irrégulier (1 m en virage, 80 m en ligne droite). Rééchantillonner à un pas fixe `STEP ≈ 10 m` par interpolation linéaire → profil stable pour la pente et l'affichage.
3. **Altitude** : renseigner `elevationM` sur les vertex rééchantillonnés (§5), puis lisser.

```
haversine(a, b):
  R = 6371000
  dLat = rad(b.lat - a.lat); dLon = rad(b.lon - a.lon)
  h = sin(dLat/2)^2 + cos(rad(a.lat))*cos(rad(b.lat))*sin(dLon/2)^2
  return 2 * R * asin(sqrt(h))
```

### 4.2 Position de l'avatar
L'avatar est un **scalaire** `distanceM` le long du parcours (pas un lat/lon). Chaque tick, la physique (§3) l'incrémente. `positionAt(distanceM)` :

1. Recherche binaire du segment `[v_i, v_{i+1}]` tel que `v_i.distanceM ≤ distanceM < v_{i+1}.distanceM`.
2. `t = (distanceM - v_i.distanceM) / (v_{i+1}.distanceM - v_i.distanceM)`.
3. Interpolation linéaire lat/lon (suffisant à l'échelle d'un segment de 10 m).

### 4.3 Fin de parcours / boucle
- `loop = true` : `distanceM = distanceM mod totalDistanceM`, tours comptés.
- `loop = false` : à `distanceM ≥ totalDistanceM`, clamp + `status = 'finished'`, forcer pente 0 et couper les consignes SIM.

---

## 5. Profil d'altitude → pente propre

> Le **DEM (Digital Elevation Model / Modèle Numérique de Terrain)** brut est fourni par un module externe (SRTM, Copernicus DEM, OpenTopoData…), hors périmètre. Cette couche consomme des altitudes ponctuelles et produit une **pente exploitable**. C'est ici que se joue le confort de pédalage.

### 5.1 Le problème
L'altitude brute est bruitée. Une pente calculée point-à-point à 10 m amplifie ce bruit : la résistance du trainer « pompe » de façon désagréable. Deux traitements sont obligatoires.

### 5.2 Lissage de l'altitude
Filtrer l'altitude **avant** de dériver. Options, par ordre de préférence :
- **Moyenne mobile / Savitzky-Golay** sur une fenêtre glissante (~50–100 m) : lisse sans trop décaler les cols.
- À défaut, moyenne glissante simple sur 5–9 échantillons (à STEP = 10 m → 50–90 m).

### 5.3 Calcul de la pente sur fenêtre
Ne pas dériver entre deux points adjacents. Calculer la pente sur une **fenêtre** `WIN ≈ 20–40 m` :

```
gradeAt(d):
  d0 = clamp(d - WIN/2, 0, total)
  d1 = clamp(d + WIN/2, 0, total)
  Δelev = elevation(d1) - elevation(d0)
  Δdist = d1 - d0
  g = 100 * Δelev / max(Δdist, 1)
  return clamp(g, -maxGradePercent, +maxGradePercent)   // borne device, doc 1
```

### 5.4 Lissage temporel côté course
En plus du lissage spatial, appliquer un lissage temporel léger sur la pente réellement envoyée au trainer (constante de temps ~1 s) pour absorber les transitions de segment. Clamp final aux capacités du device (`capabilities.maxGradePercent`, doc 1 §3).

### 5.5 Contrat consommé du module DEM
```ts
export interface ElevationProvider {
  /** altitudes (m) pour une liste de points ; peut être async (réseau/tuiles). */
  sample(points: GeoPoint[]): Promise<number[]>;
}
```
Le Ride Engine appelle `sample` une fois au chargement du parcours (batch), puis travaille en mémoire. Prévoir cache et repli (altitude plate = pente 0) si le provider échoue.

---

## 6. Arbitrage des sources de puissance

Plusieurs sources possibles simultanément : puissance du trainer (FTMS/FE-C) et capteur de pédales (CPS). Politique déterministe et configurable.

### 6.1 Règles
1. **Priorité configurable.** Défaut : si l'utilisateur a désigné un capteur de pédales comme source principale, il prime (souvent plus précis) ; sinon, le trainer.
2. **Péremption.** Un échantillon plus vieux que `STALE_MS` (≈ 3000 ms) est ignoré → bascule sur la source suivante.
3. **Repli final.** Aucune source valide → 0 W (l'avatar décélère naturellement, pas de gel).
4. **Lissage.** Appliquer aux données de course une moyenne glissante ~1 s pour la physique (évite le jitter d'accélération) ; conserver la valeur instantanée pour l'affichage si souhaité. Rendre la fenêtre configurable.
5. **Ne jamais** injecter la fréquence cardiaque ou une autre grandeur dans le flux puissance.

### 6.2 Esquisse
```ts
class PriorityPowerArbiter implements PowerArbiter {
  private srcs: PowerSource[] = [];
  private priority: PowerSourceKind[] = ['power-meter', 'trainer']; // configurable
  private ema = new Ema(1000); // moyenne exponentielle ~1 s

  currentW(now: number): number {
    for (const kind of this.priority) {
      const s = this.srcs.find(x => x.kind === kind);
      const s0 = s?.latest();
      if (s0 && now - s0.timestamp <= STALE_MS) return this.ema.push(s0.watts, now);
    }
    return this.ema.push(0, now);
  }
}
```

---

## 7. Boucle de course et cadences

- **Pas physique fixe** : 10 Hz (`dt = 100 ms`). Découplé du rendu.
- **Rendu carte** : indépendant (`requestAnimationFrame`), interpole entre deux `RideState` pour la fluidité.
- **Consignes SIM au trainer** : **throttler à ~1 Hz** (ou sur variation de pente > 0.3 %). Écrire à chaque tick physique saturerait le lien BLE (doc 1 §10).
- **Heartbeat** : ré-émettre la dernière consigne SIM toutes les N s en roulant, pour contrer le retour au neutre de certains firmwares.

### 7.1 Machine à états
```
idle ──start()──► riding ──pause()──► paused ──resume()──► riding
riding ──(fin de parcours, loop=false)──► finished
any  ──reset()──► idle
```
Sur `pause`/`finished` : figer `distanceM`, pousser pente 0 au trainer, arrêter le heartbeat.

---

## 8. Boucle de référence (pseudo-code)

```ts
function onPhysicsTick(dtMs: number) {
  if (state.status !== 'riding') return;
  const now = performance.now();

  const powerW = arbiter.currentW(now);
  const grade  = route.gradeAt(state.distanceM);     // §5, déjà lissé
  const gradeSmoothed = gradeTimeFilter.push(grade); // §5.4

  integrateMotion(dtMs / 1000, powerW, gradeSmoothed); // §3.1 -> maj v, distanceM

  if (route.finished(state.distanceM)) finish();

  // consigne trainer, throttlée
  if (simThrottle.due(now, gradeSmoothed)) {
    emitSimulation({
      gradePercent: gradeSmoothed,
      crr: rider.crr, cw: rider.cdA * RHO,
      windSpeedMps: 0,
      riderWeightKg: rider.riderWeightKg,
      bikeWeightKg: rider.bikeWeightKg,
    });
  }

  publishState({ ...state, powerW, gradePercent: gradeSmoothed,
                 position: route.positionAt(state.distanceM),
                 speedKmh: state.v * 3.6 });
}
```

---

## 9. Backlog d'implémentation

- [ ] **R1 — Types & squelette.** `Route`, `RiderProfile`, `PowerArbiter`, `RideState`, `RideEngine` (§2). Aucune physique.
- [ ] **R2 — Physique.** `integrateMotion` (§3.1) + constantes. Tests : plat (équilibre), montée 8 %, descente −6 % (accélération à P=0), roue-libre.
- [ ] **R3 — Route/polyligne.** Haversine, distances cumulées, rééchantillonnage STEP, `positionAt` (recherche binaire + interpolation), boucle/fin (§4).
- [ ] **R4 — Profil d'altitude.** Consommer `ElevationProvider`, lissage spatial (§5.2), `gradeAt` sur fenêtre (§5.3), clamp device. Tests sur profil synthétique bruité → pente stable.
- [ ] **R5 — Arbitre de puissance.** Priorité + péremption + EMA (§6). Tests : dropout d'une source, bascule, repli 0 W.
- [ ] **R6 — Boucle & états.** Tick 10 Hz, throttling SIM 1 Hz, heartbeat, machine à états (§7).
- [ ] **R7 — Intégration doc 1.** Brancher `onSimulation` → `TrainerDevice.setSimulation` ; `TrainerDevice.onTelemetry` → source de puissance « trainer ». Repli ERG pour trainers sans SIM.
- [ ] **R8 — Rejeu & carte.** Publier `RideState` ; interpolation de rendu ; rejeu d'un GPX enregistré pour valider sans matériel.

---

## 10. Stratégie de test

- **Unitaire physique :** vecteurs connus (plat/montée/descente/roue-libre) ; vérifier la vitesse d'équilibre analytique sur le plat.
- **Profil synthétique :** sinusoïde d'altitude + bruit → vérifier que la pente lissée reste bornée et sans à-coups.
- **Rejeu déterministe :** injecter une trace puissance-temps enregistrée + un GPX, vérifier distance/temps reproductibles (mock trainer du doc 1, §14).
- **Bout-en-bout sans matériel :** `MockTrainerDevice` + arbitre + Ride Engine, l'avatar parcourt un tracé réel jusqu'à la fin.

---

## 11. Références

- Modèle de puissance cycliste : équations de force standard (gravité + roulement + aérodynamique), intégration newtonienne.
- DEM ouverts : **SRTM** (NASA, ~30 m), **Copernicus DEM** (ESA, ~30/10 m), **OpenTopoData** (API open source, auto-hébergeable).
- Haversine / géodésie : formules standard, rayon terrestre 6 371 000 m.
- Domaine trainer, `SimulationParams`, modes ERG/SIM : voir `trainer-integration-spec.md`.

---

*Fin de spécification. Cette couche ne doit jamais dépendre d'un transport radio ni d'un fabricant précis : elle ne parle qu'au domaine `TrainerDevice` et à `ElevationProvider`.*
