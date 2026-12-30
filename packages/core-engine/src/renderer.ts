import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createResourceNodes, BOSS_POSITION } from './world';
import { palettes } from '../../content-packs/content';
import type { BuildingType, ResourceNode, Structure, WorldState } from './types';


function seededNoise(x: number, z: number): number {
  return Math.sin(x * 12.9898 + z * 78.233) * 43758.5453 % 1;
}

function makeTerrain(): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(64, 64, 48, 48);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  if (!positions) throw new Error('Terrain position attribute is unavailable.');
  const colors: number[] = [];
  const sand = new THREE.Color('#c9b47a');
  const grass = new THREE.Color('#65845b');
  const mist = new THREE.Color('#536b70');
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const z = positions.getZ(index);
    const coast = Math.max(0, (x - 17) / 15);
    const height = Math.sin(x * 0.22) * 0.16 + Math.cos(z * 0.19) * 0.13 + seededNoise(x, z) * 0.08;
    positions.setY(index, height - coast * 1.4);
    const color = x < 4 ? sand.clone().lerp(grass, (x + 32) / 36) : grass.clone().lerp(mist, Math.max(0, (-x - 5) / 24));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const terrain = new THREE.Mesh(geometry, material);
  terrain.receiveShadow = true;
  return terrain;
}

function makeSpriteTexture(kind: 'hero' | 'resources' | 'skirmisher' | 'boss'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable.');
  const palette = palettes[kind] ?? palettes.hero ?? [];
  context.imageSmoothingEnabled = false;
  context.fillStyle = palette[0] ?? '#000';
  context.fillRect(0, 0, 16, 16);
  const drawPixel = (x: number, y: number, colorIndex: number): void => {
    context.fillStyle = palette[colorIndex] ?? '#fff';
    context.fillRect(x, y, 1, 1);
  };
  if (kind === 'hero') {
    [[6,2],[7,2],[8,2],[9,2],[5,3],[6,3],[7,3],[8,3],[9,3],[10,3],[6,4],[7,4],[8,4],[9,4],[5,5],[6,5],[7,5],[8,5],[9,5],[10,5],[6,6],[7,6],[8,6],[9,6],[5,7],[6,7],[7,7],[8,7],[9,7],[10,7],[6,8],[9,8],[5,9],[6,9],[9,9],[10,9],[5,10],[6,10],[9,10],[10,10],[5,11],[6,11],[9,11],[10,11]].forEach(([x,y,index]) => x !== undefined && y !== undefined && index !== undefined && drawPixel(x,y,index));
  } else if (kind === 'boss') {
    for (let y = 2; y < 15; y += 1) for (let x = 2; x < 14; x += 1) if ((x + y) % 3 !== 0) drawPixel(x,y, y % 4 === 0 ? 4 : 3);
    [[4,5],[10,5],[5,6],[9,6],[6,8],[9,8],[5,10],[10,10],[4,12],[11,12]].forEach(([x,y]) => x !== undefined && y !== undefined && drawPixel(x,y,9));
  } else if (kind === 'skirmisher') {
    [[6,2],[7,2],[8,2],[9,2],[5,4],[6,4],[7,4],[8,4],[9,4],[10,4],[6,5],[7,5],[8,5],[9,5],[5,6],[6,6],[9,6],[10,6],[6,7],[9,7],[5,8],[6,8],[9,8],[10,8],[5,9],[9,9],[4,10],[5,10],[10,10],[11,10],[4,11],[10,11],[11,11]].forEach(([x,y,index]) => x !== undefined && y !== undefined && index !== undefined && drawPixel(x,y,index ?? 4));
  } else {
    for (let y = 3; y < 14; y += 1) for (let x = 3; x < 13; x += 1) if ((x * 7 + y * 3) % 5 < 2) drawPixel(x,y, 2 + ((x + y) % 5));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSprite(kind: 'hero' | 'resources' | 'skirmisher' | 'boss', scale = 1.6): THREE.Sprite {
  const material = new THREE.SpriteMaterial({ map: makeSpriteTexture(kind), alphaTest: 0.5, depthWrite: true });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(scale, scale, 1);
  sprite.center.set(0.5, 0);
  return sprite;
}

function prepareModel(source: THREE.Group, height: number): THREE.Group {
  const model = source.clone(true) as THREE.Group;
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(height / Math.max(size.y, 0.001));
  bounds.setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= bounds.min.y;
  model.position.z -= center.z;
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.roughness = 1;
        material.metalness = 0;
        material.flatShading = true;
        material.needsUpdate = true;
      }
    }
  });
  const wrapper = new THREE.Group();
  wrapper.add(model);
  wrapper.name = `model-${height}`;
  return wrapper;
}

function disposeObject(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) && !(object instanceof THREE.Sprite)) return;
    if (object instanceof THREE.Mesh) geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
}

const BUILDING_TYPES: readonly BuildingType[] = ['floor', 'wall', 'doorway', 'roof', 'pillar', 'stair', 'hearth', 'watch-turret'];

function makeBuildingGeometry(typeId: BuildingType): THREE.BufferGeometry {
  let geometry: THREE.BufferGeometry;
  switch (typeId) {
    case 'floor': geometry = new THREE.BoxGeometry(1.9, 0.18, 1.9); break;
    case 'wall': geometry = new THREE.BoxGeometry(1.9, 1.5, 0.2); break;
    case 'doorway': geometry = new THREE.BoxGeometry(1.9, 1.5, 0.25); break;
    case 'roof': geometry = new THREE.ConeGeometry(1.35, 0.8, 4); break;
    case 'pillar': geometry = new THREE.CylinderGeometry(0.22, 0.28, 1.8, 6); break;
    case 'stair': geometry = new THREE.BoxGeometry(1.4, 0.25, 1.2); break;
    case 'hearth': geometry = new THREE.CylinderGeometry(0.6, 0.85, 0.8, 6); break;
    case 'watch-turret': geometry = new THREE.CylinderGeometry(0.22, 0.28, 1.8, 6); break;
  }
  const uv = geometry.getAttribute('uv');
  const typeIndex = BUILDING_TYPES.indexOf(typeId);
  const u = (typeIndex + 0.5) / BUILDING_TYPES.length;
  for (let index = 0; index < uv.count; index += 1) uv.setXY(index, u, 0.5);
  uv.needsUpdate = true;
  return geometry;
}

function makeBuildingAtlas(): THREE.DataTexture {
  const colors = BUILDING_TYPES.map((typeId) => new THREE.Color(typeId === 'hearth' ? '#d98c4a' : '#9c6644'));
  const data = new Uint8Array(colors.flatMap((color) => [color.r * 255, color.g * 255, color.b * 255, 255]));
  const texture = new THREE.DataTexture(data, colors.length, 1, THREE.RGBAFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class GameRenderer {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly nodes: ResourceNode[];
  readonly nodeSprites = new Map<string, THREE.Sprite>();
  private readonly buildingBatches = new Map<BuildingType, THREE.InstancedMesh>();
  private readonly buildingCapacities = new Map<BuildingType, number>();
  private readonly buildingAtlas = makeBuildingAtlas();
  private readonly buildingTransform = new THREE.Object3D();
  private readonly hearthLight = new THREE.PointLight('#ffb45e', 8, 9, 2);
  private readonly playerSprite: THREE.Sprite;
  private readonly remoteSprites = new Map<string, THREE.Sprite>();
  private readonly remoteModels = new Map<string, THREE.Group>();
  private wayfarerAllyTemplate: THREE.Group | undefined;
  private readonly bossSprite: THREE.Sprite;
  private readonly bossLight: THREE.PointLight;
  private playerModel: THREE.Group | undefined;
  private bossModel: THREE.Group | undefined;
  private hearthTemplate: THREE.Group | undefined;
  private turretTemplate: THREE.Group | undefined;
  private readonly hearthModels = new Map<string, THREE.Group>();
  private readonly turretModels = new Map<string, THREE.Group>();
  private currentStructures: Structure[] = [];
  private readonly clock = new THREE.Clock();
  private disposed = false;
  private animationFrame = 0;
  private playerModelBounds: number[] | undefined;
  onFrame: ((delta: number) => void) | undefined;
  onReady: (() => void) | undefined;

  constructor(canvas: HTMLCanvasElement) {
    this.scene.background = new THREE.Color('#9db8bd');
    this.scene.fog = new THREE.Fog('#9db8bd', 32, 65);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 120);
    this.camera.position.set(10, 14, 16);
    this.camera.lookAt(0, 0, 0);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    const sun = new THREE.DirectionalLight('#ffe0a3', 3.2);
    sun.position.set(-12, 24, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -28;
    sun.shadow.camera.right = 28;
    sun.shadow.camera.top = 28;
    sun.shadow.camera.bottom = -28;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 70;
    this.scene.add(sun);
    this.scene.add(new THREE.HemisphereLight('#c9e4ec', '#4a4030', 1.5));
    this.scene.add(makeTerrain());

    const water = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.MeshStandardMaterial({ color: '#4c8790', roughness: 0.25, metalness: 0.15 }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -1.25;
    this.scene.add(water);

    this.nodes = createResourceNodes();
    for (const node of this.nodes) {
      const sprite = makeSprite('resources', node.kind === 'wood' ? 1.3 : 1.1);
      sprite.position.set(node.x, 0.05, node.z);
      sprite.userData.resourceId = node.id;
      this.scene.add(sprite);
      this.nodeSprites.set(node.id, sprite);
    }

    this.playerSprite = makeSprite('hero');
    this.playerSprite.position.set(0, 0.06, 5);
    this.scene.add(this.playerSprite);
    this.bossSprite = makeSprite('boss', 2.4);
    this.bossSprite.position.set(BOSS_POSITION.x, 0.05, BOSS_POSITION.z);
    this.scene.add(this.bossSprite);
    this.bossLight = new THREE.PointLight('#9b5de5', 5, 8);
    this.bossLight.position.set(BOSS_POSITION.x, 1.2, BOSS_POSITION.z);
    this.scene.add(this.bossLight);
    this.hearthLight.position.set(0, 1, 0);
    this.scene.add(this.hearthLight);
    this.loadModels();

    this.resize();
    window.addEventListener('resize', this.resize);
    this.animationFrame = requestAnimationFrame(this.animate);
  }

  private loadModels(): void {
    const loader = new GLTFLoader();
    const load = async (name: string, height: number): Promise<THREE.Group | undefined> => {
      const gltf = await loader.loadAsync(`/models/${name}.glb`);
      const model = prepareModel(gltf.scene, height);
      if (this.disposed) {
        disposeObject(model);
        return undefined;
      }
      return model;
    };

    void load('wayfarer', 1.8).then((model) => {
      if (!model) return;
      this.playerModel = model;
      this.playerModelBounds = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).toArray();
      model.position.copy(this.playerSprite.position);
      this.playerSprite.visible = false;
      this.scene.add(model);
    }).catch(() => undefined);
    void load('mist-warden', 2.4).then((model) => {
      if (!model) return;
      this.bossModel = model;
      model.position.copy(this.bossSprite.position);
      model.visible = this.bossLight.visible;
      this.bossSprite.visible = false;
      this.scene.add(model);
    }).catch(() => undefined);
    void load('hearth-core', 1.2).then((model) => {
      if (!model) return;
      this.hearthTemplate = model;
      model.visible = false;
      this.scene.add(model);
      this.syncBuildings(this.currentStructures);
    }).catch(() => undefined);
    void load('watch-turret', 1.5).then((model) => {
      if (!model) return;
      this.turretTemplate = model;
      model.visible = false;
      this.scene.add(model);
      this.syncBuildings(this.currentStructures);
    }).catch(() => undefined);
    void load('wayfarer-ally', 1.8).then((model) => {
      if (!model) return;
      this.wayfarerAllyTemplate = model;
      model.visible = false;
      this.scene.add(model);
    }).catch(() => undefined);
  }

  private readonly resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  getModelBounds(): Readonly<Record<string, readonly number[] | undefined>> {
    return {
      wayfarer: this.playerModelBounds,
      'mist-warden': this.bossModel ? new THREE.Box3().setFromObject(this.bossModel).getSize(new THREE.Vector3()).toArray() : undefined,
      'hearth-core': this.hearthTemplate ? new THREE.Box3().setFromObject(this.hearthTemplate).getSize(new THREE.Vector3()).toArray() : undefined,
      'watch-turret': this.turretTemplate ? new THREE.Box3().setFromObject(this.turretTemplate).getSize(new THREE.Vector3()).toArray() : undefined,
      'wayfarer-ally': this.wayfarerAllyTemplate ? new THREE.Box3().setFromObject(this.wayfarerAllyTemplate).getSize(new THREE.Vector3()).toArray() : undefined,
    };
  }

  remoteAvatarModelCount(): number {
    return this.remoteModels.size;
  }

  setRemoteAvatars(avatars: ReadonlyMap<string, { x: number; z: number }>): void {
    const activeIds = new Set(avatars.keys());
    for (const [id, sprite] of this.remoteSprites) {
      if (!activeIds.has(id)) {
        this.scene.remove(sprite);
        sprite.material.map?.dispose();
        sprite.material.dispose();
        this.remoteSprites.delete(id);
      }
    }
    for (const [id, model] of this.remoteModels) {
      if (!activeIds.has(id)) {
        this.scene.remove(model);
        this.remoteModels.delete(id);
        const sprite = this.remoteSprites.get(id);
        if (sprite) {
          this.scene.remove(sprite);
          sprite.material.map?.dispose();
          sprite.material.dispose();
          this.remoteSprites.delete(id);
        }
      }
    }
    for (const [id, position] of avatars) {
      let model = this.remoteModels.get(id);
      let sprite = this.remoteSprites.get(id);
      if (!model && this.wayfarerAllyTemplate) {
        model = this.wayfarerAllyTemplate.clone(true) as THREE.Group;
        model.visible = true;
        this.remoteModels.set(id, model);
        this.scene.add(model);
      }
      if (!model && !sprite) {
        sprite = makeSprite('skirmisher', 1.5);
        this.remoteSprites.set(id, sprite);
        this.scene.add(sprite);
      }
      if (model) {
        model.position.set(position.x, 0.06, position.z);
        if (sprite) sprite.visible = false;
      } else if (sprite) {
        sprite.visible = true;
        sprite.position.set(position.x, 0.06, position.z);
      }
    }
  }

  setWorld(world: WorldState): void {
    this.playerSprite.position.set(world.player.x, 0.06, world.player.z);
    this.playerModel?.position.copy(this.playerSprite.position);
    this.camera.position.set(world.player.x + 10, 14, world.player.z + 16);
    this.camera.lookAt(world.player.x, 0, world.player.z);
    this.bossSprite.visible = !world.boss.defeated;
    this.bossLight.visible = !world.boss.defeated;
    if (this.bossModel) {
      this.bossModel.position.copy(this.bossSprite.position);
      this.bossModel.visible = !world.boss.defeated;
    }
    this.syncBuildings(world.structures);
    for (const [id, sprite] of this.nodeSprites) {
      sprite.visible = (world.gathered[id] ?? 0) < (this.nodes.find((node) => node.id === id)?.amount ?? 0);
    }
  }

  syncBuildings(structures: Structure[]): void {
    this.currentStructures = structures;
    const counts = new Map<BuildingType, number>();
    for (const typeId of BUILDING_TYPES) counts.set(typeId, 0);
    for (const structure of structures) counts.set(structure.typeId, (counts.get(structure.typeId) ?? 0) + 1);

    for (const [typeId, count] of counts) {
      let batch = this.buildingBatches.get(typeId);
      if (count > 0 && !batch) {
        batch = new THREE.InstancedMesh(
          makeBuildingGeometry(typeId),
          new THREE.MeshStandardMaterial({ map: this.buildingAtlas, roughness: 0.85, flatShading: true }),
          Math.max(count, 32),
        );
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.castShadow = true;
        batch.receiveShadow = true;
        batch.frustumCulled = false;
        this.buildingBatches.set(typeId, batch);
        this.buildingCapacities.set(typeId, Math.max(count, 32));
        this.scene.add(batch);
      }
      if (!batch) continue;
      if ((this.buildingCapacities.get(typeId) ?? 0) < count) {
        const replacement = new THREE.InstancedMesh(batch.geometry, batch.material as THREE.Material, Math.max(count, 32));
        replacement.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        replacement.castShadow = true;
        replacement.receiveShadow = true;
        replacement.frustumCulled = false;
        const matrix = new THREE.Matrix4();
        for (let index = 0; index < batch.count; index += 1) {
          batch.getMatrixAt(index, matrix);
          replacement.setMatrixAt(index, matrix);
        }
        this.scene.remove(batch);
        batch.dispose();
        // The replacement shares the geometry and material, so only the old instance buffer is released here.
        batch = replacement;
        this.buildingBatches.set(typeId, batch);
        this.buildingCapacities.set(typeId, Math.max(count, 32));
        this.scene.add(batch);
      }
      batch.count = (typeId === 'hearth' && this.hearthTemplate) || (typeId === 'watch-turret' && this.turretTemplate) ? 0 : count;
    }
    for (const [typeId, batch] of this.buildingBatches) {
      if ((counts.get(typeId) ?? 0) === 0) {
        this.scene.remove(batch);
        batch.dispose();
        batch.geometry.dispose();
        (batch.material as THREE.Material).dispose();
        this.buildingBatches.delete(typeId);
        this.buildingCapacities.delete(typeId);
      }
    }

    this.syncHearthModels(structures);
    this.syncTurretModels(structures);

    const indices = new Map<BuildingType, number>();
    for (const structure of structures) {
      const batch = this.buildingBatches.get(structure.typeId);
      if (!batch) continue;
      const index = indices.get(structure.typeId) ?? 0;
      this.buildingTransform.position.set(structure.x, structure.y + 0.1, structure.z);
      this.buildingTransform.rotation.set(0, structure.rotation * Math.PI / 2, 0);
      this.buildingTransform.scale.set(1, 1, 1);
      this.buildingTransform.updateMatrix();
      batch.setMatrixAt(index, this.buildingTransform.matrix);
      indices.set(structure.typeId, index + 1);
    }
    for (const batch of this.buildingBatches.values()) batch.instanceMatrix.needsUpdate = true;

    const hearth = structures.find((structure) => structure.typeId === 'hearth');
    this.hearthLight.visible = hearth !== undefined;
    if (hearth) this.hearthLight.position.set(hearth.x, hearth.y + 1, hearth.z);
  }

  private syncHearthModels(structures: Structure[]): void {
    const hearths = structures.filter((structure) => structure.typeId === 'hearth');
    const activeIds = new Set(hearths.map((structure) => structure.id));
    for (const [id, model] of this.hearthModels) {
      if (!activeIds.has(id)) {
        this.scene.remove(model);
        this.hearthModels.delete(id);
      }
    }
    if (!this.hearthTemplate) return;
    for (const structure of hearths) {
      let model = this.hearthModels.get(structure.id);
      if (!model) {
        model = this.hearthTemplate.clone(true) as THREE.Group;
        model.visible = true;
        this.hearthModels.set(structure.id, model);
        this.scene.add(model);
      }
      model.position.set(structure.x, structure.y + 0.1, structure.z);
      model.rotation.y = structure.rotation * Math.PI / 2;
    }
  }

  private syncTurretModels(structures: Structure[]): void {
    const turrets = structures.filter((structure) => structure.typeId === 'watch-turret');
    const activeIds = new Set(turrets.map((structure) => structure.id));
    for (const [id, model] of this.turretModels) {
      if (!activeIds.has(id)) {
        this.scene.remove(model);
        this.turretModels.delete(id);
      }
    }
    if (!this.turretTemplate) return;
    for (const structure of turrets) {
      let model = this.turretModels.get(structure.id);
      if (!model) {
        model = this.turretTemplate.clone(true) as THREE.Group;
        model.visible = true;
        this.turretModels.set(structure.id, model);
        this.scene.add(model);
      }
      model.position.set(structure.x, structure.y + 0.1, structure.z);
      model.rotation.y = structure.rotation * Math.PI / 2;
    }
  }

  setBuildPreview(position: { x: number; z: number }, visible: boolean): void {
    let preview = this.scene.getObjectByName('build-preview') as THREE.Mesh | undefined;
    if (!preview) {
      preview = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 1.9), new THREE.MeshBasicMaterial({ color: '#f4dfaa', transparent: true, opacity: 0.5, depthWrite: false }));
      preview.name = 'build-preview';
      this.scene.add(preview);
    }
    preview.visible = visible;
    preview.position.set(position.x, 0.2, position.z);
  }

  setBossTelegraph(active: boolean): void {
    this.bossSprite.material.color.set(active ? '#ffb4a2' : '#ffffff');
    this.bossModel?.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) material.color.set(active ? '#ffb4a2' : '#ffffff');
      }
    });
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.animationFrame = requestAnimationFrame(this.animate);
    const delta = Math.min(this.clock.getDelta(), 0.05);
    this.onFrame?.(delta);
    this.renderer.render(this.scene, this.camera);
    if (!this.renderer.domElement.dataset.firstFrameRendered) {
      this.renderer.domElement.dataset.firstFrameRendered = 'true';
      this.onReady?.();
    }
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animationFrame);
    window.removeEventListener('resize', this.resize);
    this.buildingAtlas.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
    });
    disposeObject(this.scene);
    this.renderer.dispose();
  }
}
