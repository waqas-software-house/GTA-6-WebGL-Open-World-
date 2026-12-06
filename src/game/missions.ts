import * as THREE from 'three';
import { MissionCheckpoint, MissionState } from './types';

interface MissionTemplate {
  id: string;
  title: string;
  description: string;
  reward: number;
  steps: MissionCheckpoint[];
}

const MISSIONS: MissionTemplate[] = [
  {
    id: 'ocean_drop',
    title: 'Ocean Crown & Galleria',
    description: 'Walk inside Ocean Crown Hotel Lobby and Vice Galleria Shopping Mall.',
    reward: 1400,
    steps: [
      { x: 75.5, y: 0.2, z: 0, radius: 4.5, label: 'Enter Ocean Crown Hotel Lobby' },
      { x: -30, y: 0.2, z: 88, radius: 5.5, label: 'Walk inside Vice Galleria Shopping Mall' },
    ],
  },
  {
    id: 'bridge_estates',
    title: 'Bridge & Starfish Run',
    description: 'Cross the Vice Bay Cable-Stayed Bridge into Starfish Estates.',
    reward: 1800,
    steps: [
      { x: 0, y: 3.85, z: 132, radius: 5.5, label: 'Cross Vice Bay Suspension Bridge' },
      { x: 0, y: 0.2, z: 192, radius: 6.0, label: 'Arrive at Starfish Estates' },
    ],
  },
  {
    id: 'hospital_ems',
    title: 'Vice General EMS',
    description: 'Respond to Vice General Hospital Bay and check Downtown Plaza.',
    reward: 2000,
    steps: [
      { x: 18, y: 0.2, z: 65, radius: 5.5, label: 'Report to Vice General Hospital Bay' },
      { x: -30, y: 0.2, z: -22, radius: 4.5, label: 'Inspect Bayfront Park Fountain' },
    ],
  },
  {
    id: 'emerald_summit',
    title: 'Emerald Ridge Climb',
    description: 'Drive up the winding Mountain Overlook Road to Emerald Summit.',
    reward: 2600,
    steps: [
      { x: -16, y: 8.5, z: -165, radius: 6.5, label: 'Ascend Emerald Overlook Road' },
      { x: -46, y: 21.5, z: -235, radius: 7.5, label: 'Reach Emerald Summit Overlook' },
    ],
  },
  {
    id: 'jet_takeoff',
    title: 'Nimbus Jet Departure',
    description: 'Board the Nimbus Business Jet on Vice Airport Runway and climb through the sky.',
    reward: 4200,
    steps: [
      { x: -142, y: 0.2, z: 168, radius: 8.0, label: 'Board Nimbus Business Jet at Runway' },
      { x: -142, y: 18, z: 45, radius: 13.0, label: 'Takeoff North & Climb (18m)' },
      { x: 0, y: 42, z: -30, radius: 16.0, label: 'Soar over Downtown Skyline (42m)' },
    ],
  },
  {
    id: 'tunnel_pursuit',
    title: 'Emerald Tunnel Blitz',
    description: 'Race north through the Emerald Mountain Tunnel to Pinewood Route Diner.',
    reward: 2800,
    steps: [
      { x: 0, y: 0.2, z: -172, radius: 7.0, label: 'Enter Emerald Mountain Tunnel South' },
      { x: 0, y: 0.2, z: -248, radius: 7.5, label: 'Speed through Tunnel Core' },
      { x: -33, y: 0.2, z: -395, radius: 6.5, label: 'Arrive at Pinewood Route Diner' },
    ],
  },
  {
    id: 'fort_horizon_raid',
    title: 'Fort Horizon Infiltration',
    description: 'Breach Fort Horizon Military Base, reach the Command Bunker, and extract by Gunship.',
    reward: 4800,
    steps: [
      { x: -264, y: 0.2, z: -360, radius: 7.5, label: 'Breach Fort Horizon East Gate' },
      { x: -350, y: 0.2, z: -335, radius: 6.5, label: 'Reach Fort Horizon Command Bunker' },
      { x: -302, y: 0.2, z: -296, radius: 7.5, label: 'Extract via Valkyrie Gunship Pad' },
    ],
  },
  {
    id: 'seaport_armory',
    title: 'Seaport Docks Lockdown',
    description: 'Sweep the Vice Seaport Cargo Yard and report back to Vice Medical Bay.',
    reward: 2400,
    steps: [
      { x: -135, y: 0.2, z: 332, radius: 7.0, label: 'Sweep Vice Seaport Depot' },
      { x: 18, y: 0.2, z: 65, radius: 6.5, label: 'Return to Vice Medical Center' },
    ],
  },
];

export class MissionManager {
  private beaconGroup: THREE.Group;
  private pillarMat: THREE.MeshBasicMaterial;
  private ringMesh: THREE.Mesh;
  private missionIndex = 0;
  private stepIndex = 0;
  private active = true;

  constructor(scene: THREE.Scene) {
    this.beaconGroup = new THREE.Group();
    this.pillarMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 1.4, 24, 16, 1, true),
      this.pillarMat,
    );
    pillar.position.y = 12;

    this.ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.2, 0.14, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
    );
    this.ringMesh.rotation.x = Math.PI / 2;
    this.ringMesh.position.y = 0.25;

    this.beaconGroup.add(pillar, this.ringMesh);
    scene.add(this.beaconGroup);
    this.syncBeacon();
  }

  public getState(): MissionState | null {
    if (!this.active) return null;
    const tpl = MISSIONS[this.missionIndex];
    const target = tpl.steps[this.stepIndex];
    return {
      id: tpl.id,
      title: tpl.title,
      description: target.label,
      stepIndex: this.stepIndex,
      totalSteps: tpl.steps.length,
      reward: tpl.reward,
      active: true,
      target,
    };
  }

  public cycleMission(): string {
    this.missionIndex = (this.missionIndex + 1) % MISSIONS.length;
    this.stepIndex = 0;
    this.active = true;
    this.syncBeacon();
    return MISSIONS[this.missionIndex].title;
  }

  private syncBeacon(): void {
    const tpl = MISSIONS[this.missionIndex];
    const target = tpl.steps[this.stepIndex];
    this.beaconGroup.visible = this.active;
    if (target) {
      this.beaconGroup.position.set(target.x, target.y, target.z);
      const scale = Math.max(0.75, target.radius / 3.5);
      this.ringMesh.scale.setScalar(scale);
    }
  }

  public update(
    elapsed: number,
    playerPos: THREE.Vector3,
    onStepComplete: (label: string, reward: number, missionDone: boolean) => void,
  ): void {
    if (!this.active) return;

    this.ringMesh.rotation.z = elapsed * 1.8;
    this.pillarMat.opacity = 0.26 + Math.sin(elapsed * 3.5) * 0.1;

    const tpl = MISSIONS[this.missionIndex];
    const target = tpl.steps[this.stepIndex];
    const dx = playerPos.x - target.x;
    const dy = playerPos.y - target.y;
    const dz = playerPos.z - target.z;
    const horizDist = Math.hypot(dx, dz);

    if (horizDist <= target.radius && Math.abs(dy) <= 8.0) {
      this.stepIndex++;
      if (this.stepIndex >= tpl.steps.length) {
        const reward = tpl.reward;
        const completedTitle = tpl.title;
        this.missionIndex = (this.missionIndex + 1) % MISSIONS.length;
        this.stepIndex = 0;
        this.syncBeacon();
        onStepComplete(`${completedTitle} Complete! +$${reward}`, reward, true);
      } else {
        this.syncBeacon();
        onStepComplete('Checkpoint Reached', 150, false);
      }
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.beaconGroup);
    this.beaconGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
