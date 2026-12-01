// 뼈 애니메이션 작업 파일 — 조각 목록 · 뼈대 트리 · 동작 키프레임을 저장하고 복원합니다.
// 화면(DOM)을 쓰지 않는 순수 모듈로 Node 시험이 그대로 돌립니다.
import { boneWorldTransforms, invert, multiply, pieceTransform, rigRestTransforms, transformPoint, translate } from './rig-render.js';
import { CURRENT_PROFILE, currentCanvas } from './profile.js';

export const SCHEMA = 'dotfactory-web/rig-1';
export const DEFAULT_MOTION_NAME = 'walk';

function wrapBoneDisplayAngle(value) {
  const wrapped = ((value + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 && value > 0 ? 180 : wrapped;
}

export function boneAngleToDisplay(angle) {
  return wrapBoneDisplayAngle(Math.round(Number(angle) - 90));
}

export function displayAngleToBone(angle) {
  return wrapBoneDisplayAngle(Math.round(Number(angle))) + 90;
}

/** 캐릭터가 보는 방향을 기준으로 L·R을 붙인 기본 뼈 나무입니다. */
export const DEFAULT_BONES = CURRENT_PROFILE.bones;

const BONE_LABELS = CURRENT_PROFILE.boneLabels;

export function boneLabel(name) {
  return BONE_LABELS[name] || name;
}

/** 조각의 기본 그리기 순서(z_index) 표입니다. character_rig.tscn 과 같습니다. */
export const DEFAULT_Z_INDEX = CURRENT_PROFILE.zOrder;

export function cloneDefaultBones() {
  return DEFAULT_BONES.map(cloneBone);
}

export function defaultZIndex(slot = '', piece = '') {
  const s = String(slot || ''), p = String(piece || '');
  const key = `${s}_${p}`;
  if (key in DEFAULT_Z_INDEX) return DEFAULT_Z_INDEX[key];
  if (s === 'face') return 0;
  if (s === 'outfit') return 10;
  return 5;
}

export function defaultBoneFor(slot = '', piece = '', bones = null, selectedBone = null) {
  if (selectedBone) {
    if (!bones || !Array.isArray(bones) || bones.some(b => b.name === selectedBone)) {
      return selectedBone;
    }
  }
  if (slot !== 'extra') {
    const target = slotDefaultBone(piece);
    if (!bones || !Array.isArray(bones) || bones.some(b => b.name === target)) return target;
  }
  if (bones && Array.isArray(bones)) {
    if (bones.some(b => b.name === CURRENT_PROFILE.fallbackBone)) return CURRENT_PROFILE.fallbackBone;
    return bones[0]?.name || CURRENT_PROFILE.bones[0].name;
  }
  return CURRENT_PROFILE.fallbackBone;
}

function slotDefaultBone(piece = '') {
  const p = String(piece || '');
  if (p === 'torso' || p === 'body') return 'Torso';
  if (p.startsWith('arm_l')) return 'ArmL';
  if (p.startsWith('arm_r')) return 'ArmR';
  if (p.startsWith('leg_l') || p.startsWith('foot_l') || p.startsWith('shoe_l')) return 'LegL';
  if (p.startsWith('leg_r') || p.startsWith('foot_r') || p.startsWith('shoe_r')) return 'LegR';
  return 'Head';
}

export function isValidBoneName(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  return /^[A-Za-z0-9_]+$/.test(trimmed);
}

export function addBone(bones, { name, parent = null } = {}) {
  const safeBones = normalizeBones(bones);
  if (!name || !isValidBoneName(name)) {
    throw new Error('뼈 이름은 영문, 숫자, _ 만 쓸 수 있습니다');
  }
  const cleanName = name.trim();
  if (safeBones.some(b => b.name === cleanName)) {
    throw new Error(`뼈 이름 「${cleanName}」이 이미 있습니다`);
  }
  const cleanParent = parent ? String(parent).trim() : null;
  if (cleanParent && !safeBones.some(b => b.name === cleanParent)) {
    throw new Error(`부모 뼈 「${cleanParent}」를 찾을 수 없습니다`);
  }
  const newBone = {
    name: cleanName,
    parent: cleanParent,
    pos: [0, -4],
    angle: 90,
    length: 4,
  };
  return [...safeBones, newBone];
}

export function removeBone({ bones, pieces = [], animations = null, restPose = null, presetLayers = [] } = {}, boneName = '') {
  const safeBones = normalizeBones(bones);
  if (safeBones.length <= 1) {
    throw new Error('마지막 뼈는 지울 수 없습니다');
  }
  const target = safeBones.find(b => b.name === boneName);
  if (!target) {
    throw new Error(`뼈 「${boneName}」를 찾을 수 없습니다`);
  }

  const worlds = boneWorldTransforms(safeBones);
  const parentName = target.parent;
  const parentWorld = parentName ? worlds.get(parentName) : null;
  const parentInv = parentWorld ? invert(parentWorld.matrix) : null;

  const reparentedChildren = [];
  const newBones = [];
  for (const b of safeBones) {
    if (b.name === boneName) continue;
    if (b.parent === boneName) {
      reparentedChildren.push(b.name);
      const childWorld = worlds.get(b.name);
      let newPos, newAngle;
      if (parentWorld) {
        const p = transformPoint(parentInv, childWorld.x, childWorld.y);
        newPos = [Math.round(p[0]), Math.round(p[1])];
        newAngle = Math.round((childWorld.angle - parentWorld.angle + 90) * 10000) / 10000;
      } else {
        newPos = [Math.round(childWorld.x), Math.round(childWorld.y)];
        newAngle = Math.round((childWorld.angle + 90) * 10000) / 10000;
      }
      newBones.push({
        name: b.name,
        parent: parentName,
        pos: newPos,
        angle: newAngle,
        length: b.length,
      });
    } else {
      newBones.push({
        name: b.name,
        parent: b.parent,
        pos: [...b.pos],
        angle: b.angle,
        length: b.length,
      });
    }
  }

  // 지운 뼈에 붙은 그림은 함께 지우고, 그림이 하나도 남지 않은 그룹도 뺍니다(replaceSkeletonInRig와 같은 규칙).
  const sourcePieces = Array.isArray(pieces) ? pieces : [];
  const newPieces = sourcePieces.filter(p => p && p.bone !== boneName).map(p => ({ ...p }));
  const remainingGroupKeys = new Set(newPieces.map(p => p.presetLayerKey).filter(Boolean));
  const sourceLayers = Array.isArray(presetLayers) ? presetLayers : [];
  const newPresetLayers = sourceLayers
    .filter(layer => layer && remainingGroupKeys.has(layer.key))
    .map(layer => ({ ...layer }));

  const restAppliedBones = applyRestPose(safeBones, restPose).bones;
  const restWorlds = boneWorldTransforms(restAppliedBones);
  const restParentWorld = parentName ? restWorlds.get(parentName) : null;
  const restParentInv = restParentWorld ? invert(restParentWorld.matrix) : null;

  const baseRest = (restPose && typeof restPose === 'object') ? restPose : defaultRestPose();
  const newRestPose = {};
  for (const [k, v] of Object.entries(baseRest)) {
    if (k !== boneName) {
      newRestPose[k] = { ...v, pos: [...v.pos] };
    }
  }
  for (const childName of reparentedChildren) {
    const childRestWorld = restWorlds.get(childName);
    if (!childRestWorld) continue;
    let restPos, restAngle;
    if (restParentWorld) {
      const p = transformPoint(restParentInv, childRestWorld.x, childRestWorld.y);
      restPos = [Math.round(p[0]), Math.round(p[1])];
      restAngle = Math.round((childRestWorld.angle - restParentWorld.angle + 90) * 10000) / 10000;
    } else {
      restPos = [Math.round(childRestWorld.x), Math.round(childRestWorld.y)];
      restAngle = Math.round((childRestWorld.angle + 90) * 10000) / 10000;
    }
    newRestPose[childName] = { pos: restPos, angle: restAngle };
  }

  let newAnimations = null;
  if (animations && typeof animations === 'object') {
    newAnimations = {};
    for (const [motionName, motion] of Object.entries(animations)) {
      const newTracks = {};
      if (motion.tracks) {
        for (const [k, v] of Object.entries(motion.tracks)) {
          if (k !== boneName) {
            newTracks[k] = { ...v };
          }
        }
      }
      newAnimations[motionName] = {
        ...motion,
        tracks: newTracks,
      };
    }
  }

  return {
    bones: newBones,
    pieces: newPieces,
    presetLayers: newPresetLayers,
    animations: newAnimations,
    restPose: newRestPose,
    reparentedChildren,
    removedPieceCount: sourcePieces.length - newPieces.length,
    removedGroupCount: sourceLayers.length - newPresetLayers.length,
  };
}

function finite(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${label} 값이 올바르지 않습니다`);
  return number;
}

function cloneBone(bone) {
  return { name: bone.name, parent: bone.parent, pos: [...bone.pos], angle: bone.angle, length: bone.length };
}

export function defaultAnimations() {
  return { [DEFAULT_MOTION_NAME]: { length: 0.8, loop: true, step: 0.2, tracks: {} } };
}

function integer(value, label) {
  const number = finite(value, label);
  if (!Number.isInteger(number)) throw new Error(`${label} 값은 정수여야 합니다`);
  return number;
}

export function defaultRestPose() {
  const pose = {};
  for (const bone of DEFAULT_BONES) {
    pose[bone.name] = { pos: [...bone.pos], angle: bone.angle };
  }
  return pose;
}

export function createRestPose(bones) {
  const pose = {};
  for (const bone of normalizeBones(bones)) {
    pose[bone.name] = { pos: [...bone.pos], angle: bone.angle };
  }
  return pose;
}

export function normalizeRestPose(value) {
  if (value == null) return defaultRestPose();
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('초기값(restPose) 자료가 깨졌습니다');
  const result = {};
  for (const [name, entry] of Object.entries(value)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`뼈 「${name}」의 초기값이 깨졌습니다`);
    if (!Array.isArray(entry.pos) || entry.pos.length !== 2) throw new Error(`뼈 「${name}」의 초기값 위치가 깨졌습니다`);
    result[name] = {
      pos: [integer(entry.pos[0], `뼈 「${name}」 초기값 X`), integer(entry.pos[1], `뼈 「${name}」 초기값 Y`)],
      angle: finite(entry.angle ?? 90, `뼈 「${name}」 초기값 각도`),
    };
  }
  if (!Object.keys(result).length) return defaultRestPose();
  return result;
}

export function applyRestPose(bones, restPose) {
  if (!Array.isArray(bones)) return { bones: [], changed: false };
  const safePose = restPose || defaultRestPose();
  let changed = false;
  const result = bones.map(bone => {
    const entry = safePose[bone.name];
    if (!entry) return { ...bone, pos: [...bone.pos] };
    const samePos = bone.pos[0] === entry.pos[0] && bone.pos[1] === entry.pos[1];
    const sameAngle = bone.angle === entry.angle;
    if (samePos && sameAngle) {
      return { ...bone, pos: [...bone.pos] };
    }
    changed = true;
    return {
      ...bone,
      pos: [entry.pos[0], entry.pos[1]],
      angle: entry.angle,
    };
  });
  return { bones: result, changed };
}

export function resetBonesToDefaults({ bones, restPose = null, defaults = DEFAULT_BONES } = {}) {
  const currentBones = normalizeBones(bones);
  const defaultBones = normalizeBones(defaults);
  const defaultNames = new Set(defaultBones.map(bone => bone.name));
  const customBones = currentBones.filter(bone => !defaultNames.has(bone.name));
  const nextBones = [...defaultBones, ...customBones];
  const nextRestPose = createRestPose(nextBones);
  const currentRestPose = restPose == null ? createRestPose(defaultBones) : normalizeRestPose(restPose);
  const changed = JSON.stringify(currentBones) !== JSON.stringify(nextBones)
    || JSON.stringify(currentRestPose) !== JSON.stringify(nextRestPose);
  return { bones: nextBones, restPose: nextRestPose, changed };
}

function normalizeTrack(value, motionName, boneName, length, step) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`움직임 「${motionName}」의 뼈 「${boneName}」 키가 깨졌습니다`);
  const times = value.times, positions = value.positions, rotations = value.rotations;
  if (!Array.isArray(times) || !Array.isArray(positions) || !Array.isArray(rotations) || times.length !== positions.length || times.length !== rotations.length) {
    throw new Error(`움직임 「${motionName}」의 뼈 「${boneName}」 키 배열 길이가 다릅니다`);
  }
  const safe = { times: [], positions: [], rotations: [] };
  let previous = -Infinity;
  for (let index = 0; index < times.length; index++) {
    const time = finite(times[index], `움직임 「${motionName}」 키 시간`);
    const aligned = Math.round(time / step) * step;
    if (time < 0 || time >= length || Math.abs(time - aligned) > 1e-7 || time <= previous) {
      throw new Error(`움직임 「${motionName}」의 뼈 「${boneName}」 키 시간이 올바르지 않습니다`);
    }
    const pos = positions[index];
    if (!Array.isArray(pos) || pos.length !== 2) throw new Error(`움직임 「${motionName}」의 뼈 「${boneName}」 위치가 깨졌습니다`);
    safe.times.push(Number(aligned.toFixed(9)));
    safe.positions.push([integer(pos[0], `뼈 「${boneName}」 X`), integer(pos[1], `뼈 「${boneName}」 Y`)]);
    safe.rotations.push(integer(rotations[index], `뼈 「${boneName}」 각도`));
    previous = time;
  }
  return safe;
}

/** 움직임 이름·설정·트랙을 검사합니다. 움직임 값이 없는 1·2단계 파일만 기본 walk 하나로 엽니다. */
export function normalizeAnimations(value, bones) {
  if (value == null) return defaultAnimations();
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('움직임 자료가 깨졌습니다');
  const boneNames = new Set(normalizeBones(bones).map(bone => bone.name));
  const result = {};
  for (const [rawName, motion] of Object.entries(value)) {
    const name = String(rawName).trim();
    if (!name || name in result) throw new Error('움직임 이름이 비었거나 겹칩니다');
    if (!motion || typeof motion !== 'object' || Array.isArray(motion)) throw new Error(`움직임 「${name}」 자료가 깨졌습니다`);
    const length = finite(motion.length, `움직임 「${name}」 길이`);
    const step = finite(motion.step, `움직임 「${name}」 키 간격`);
    if (length <= 0 || length > 3600 || step <= 0 || step > length) throw new Error(`움직임 「${name}」 길이 또는 키 간격이 올바르지 않습니다`);
    if (!motion.tracks || typeof motion.tracks !== 'object' || Array.isArray(motion.tracks)) throw new Error(`움직임 「${name}」 트랙이 깨졌습니다`);
    const tracks = {};
    for (const [boneName, track] of Object.entries(motion.tracks)) {
      if (!boneNames.has(boneName)) throw new Error(`움직임 「${name}」이 모르는 뼈 「${boneName}」를 가리킵니다`);
      tracks[boneName] = normalizeTrack(track, name, boneName, length, step);
    }
    result[name] = { length, loop: motion.loop !== false, step, tracks };
  }
  return result;
}

/** 뼈 이름·부모·수치와 순환 관계를 검사하고 별도 사본을 돌려줍니다. */
export function normalizeBones(value) {
  if (value == null) return cloneDefaultBones(); // 1단계 파일 호환
  if (!Array.isArray(value) || value.length === 0) throw new Error('뼈 목록이 비어 있거나 깨졌습니다');

  const bones = value.map((bone, index) => {
    if (!bone || typeof bone !== 'object') throw new Error(`${index + 1}번째 뼈가 깨졌습니다`);
    const name = typeof bone.name === 'string' ? bone.name.trim() : '';
    if (!name) throw new Error(`${index + 1}번째 뼈 이름이 비어 있습니다`);
    const parent = bone.parent == null || bone.parent === '' ? null : String(bone.parent).trim();
    if (!Array.isArray(bone.pos) || bone.pos.length !== 2) throw new Error(`뼈 「${name}」 위치가 깨졌습니다`);
    return {
      name,
      parent,
      pos: [finite(bone.pos[0], `뼈 「${name}」 X`), finite(bone.pos[1], `뼈 「${name}」 Y`)],
      angle: finite(bone.angle ?? 90, `뼈 「${name}」 각도`),
      length: Math.max(0, finite(bone.length ?? 4, `뼈 「${name}」 길이`)),
    };
  });

  const names = new Set();
  for (const bone of bones) {
    if (names.has(bone.name)) throw new Error(`뼈 이름 「${bone.name}」이 둘 이상입니다`);
    names.add(bone.name);
  }
  for (const bone of bones) {
    if (bone.parent === bone.name) throw new Error(`뼈 「${bone.name}」은 자기 자신을 부모로 둘 수 없습니다`);
    if (bone.parent && !names.has(bone.parent)) throw new Error(`뼈 「${bone.name}」의 부모 「${bone.parent}」를 찾을 수 없습니다`);
  }

  const byName = new Map(bones.map(bone => [bone.name, bone]));
  for (const start of bones) {
    const seen = new Set([start.name]);
    let current = start;
    while (current.parent) {
      if (seen.has(current.parent)) throw new Error(`뼈 「${start.name}」의 부모 관계가 원을 이룹니다`);
      seen.add(current.parent);
      current = byName.get(current.parent);
    }
  }
  return bones;
}

const RADIANS_TO_DEGREES = 180 / Math.PI;
const tidyRigNumber = value => {
  const tidy = Number(value.toFixed(10));
  return Object.is(tidy, -0) ? 0 : tidy;
};

function nearestEquivalentAngle(value, reference) {
  return value + 360 * Math.round((reference - value) / 360);
}

function rigidParts(matrix, referenceAngle = 0) {
  const rawAngle = Math.atan2(matrix[1], matrix[0]) * RADIANS_TO_DEGREES;
  return {
    pos: [matrix[4], matrix[5]],
    angle: nearestEquivalentAngle(rawAngle, referenceAngle),
  };
}

/**
 * 뼈 하나를 고칩니다. linked=false이면 직접 붙은 그림과 직접 자식 뼈를 역보정해
 * 그 아래 가지 전체의 화면 변환을 유지합니다. 그림 pos·rot만 파일 형식에 맞춰 정수로 반올림합니다.
 */
export function editRigBone({ bones, pieces = [], restPose = null } = {}, boneName, change = {}, linked = true) {
  const beforeBones = normalizeBones(bones);
  const current = beforeBones.find(bone => bone.name === boneName);
  if (!current) throw new Error(`뼈 「${boneName}」를 찾을 수 없습니다`);
  const afterBones = normalizeBones(beforeBones.map(bone => bone.name === boneName
    ? { ...bone, pos: [...bone.pos], ...change }
    : { ...bone, pos: [...bone.pos] }));
  const copiedPieces = pieces.map(piece => ({
    ...piece,
    pos: piece.pos ? [...piece.pos] : [0, 0],
    rot: Number(piece.rot) || 0,
  }));

  const beforeWorld = boneWorldTransforms(beforeBones);
  const afterWorld = boneWorldTransforms(afterBones);
  const beforeRestBones = restPose ? applyRestPose(beforeBones, restPose).bones : beforeBones;
  const beforeRest = rigRestTransforms(beforeRestBones);
  const afterTarget = afterWorld.get(boneName);

  const fixedBones = linked ? afterBones : afterBones.map(bone => {
    if (bone.parent !== boneName) return bone;
    const local = multiply(invert(afterTarget.matrix), beforeWorld.get(bone.name).matrix);
    const parts = rigidParts(local, bone.angle - 90);
    return {
      ...bone,
      pos: parts.pos.map(Math.round),
      angle: tidyRigNumber(parts.angle + 90),
    };
  });

  const normalizedBones = normalizeBones(fixedBones);
  // rest가 편집 뒤 뼈를 따라가므로 모든 그림의 pos·rot을 새 뼈 기준으로 다시 계산합니다.
  // 링크 켜짐은 그 그림이 붙은 뼈의 월드 변화만큼 따라가고, 꺼짐은 편집 전 화면 자리를 지킵니다.
  const finalWorld = boneWorldTransforms(normalizedBones);
  const finalRest = rigRestTransforms(normalizedBones);
  const fixedPieces = copiedPieces.map(piece => {
    const beforeBone = beforeWorld.get(piece.bone);
    const finalBone = finalWorld.get(piece.bone);
    if (!beforeBone || !finalBone) return piece;
    const beforeMatrix = pieceTransform(beforeWorld, beforeRest, piece.bone, piece.pos, piece.rot);
    const desired = linked
      ? multiply(finalBone.matrix, multiply(invert(beforeBone.matrix), beforeMatrix))
      : beforeMatrix;
    const { x, y } = finalRest.get(piece.bone);
    const local = multiply(invert(finalBone.matrix), multiply(desired, translate(x, y)));
    const parts = rigidParts(local, piece.rot);
    return {
      ...piece,
      pos: parts.pos.map(Math.round),
      rot: Math.round(parts.angle),
    };
  });
  return { bones: normalizedBones, pieces: fixedPieces, restPose: createRestPose(normalizedBones) };
}

/**
 * 옛 rig-1 작업 자료의 초기값(restPose)이 뼈와 다를 때, 차이를 그림 pos·rot으로 옮기고
 * restPose를 현재 뼈와 같게 맞춥니다. 화면 위치는 pos·rot의 정수 반올림 범위에서 유지됩니다.
 */
export function alignRigRestPose(project) {
  if (!project || typeof project !== 'object') return project;
  const bones = project.bones;
  if (!Array.isArray(bones) || !bones.length) return project;
  const rawRest = project.restPose;
  if (!rawRest || typeof rawRest !== 'object') {
    return { ...project, restPose: createRestPose(bones) };
  }
  const normRest = normalizeRestPose(rawRest);
  const isDifferent = bones.some(bone => {
    const entry = normRest[bone.name];
    if (!entry) return true;
    return entry.pos[0] !== bone.pos[0] || entry.pos[1] !== bone.pos[1] || entry.angle !== bone.angle;
  });
  if (!isDifferent) {
    return { ...project, restPose: createRestPose(bones) };
  }

  const beforeWorld = boneWorldTransforms(bones);
  const beforeRest = rigRestTransforms(applyRestPose(bones, normRest).bones);
  const nextRest = rigRestTransforms(bones);
  const pieces = Array.isArray(project.pieces) ? project.pieces : [];
  const nextPieces = pieces.map(piece => {
    const boneEntry = beforeWorld.get(piece.bone);
    if (!boneEntry) return { ...piece };
    const beforeMatrix = pieceTransform(beforeWorld, beforeRest, piece.bone, piece.pos, piece.rot);
    const { x, y } = nextRest.get(piece.bone);
    const local = multiply(invert(boneEntry.matrix), multiply(beforeMatrix, translate(x, y)));
    const parts = rigidParts(local, Number(piece.rot) || 0);
    return {
      ...piece,
      pos: parts.pos.map(Math.round),
      rot: Math.round(parts.angle),
    };
  });

  return {
    ...project,
    pieces: nextPieces,
    restPose: createRestPose(bones),
  };
}

function normalizeCanvas(value) {
  if (value == null) return currentCanvas();
  if (!Array.isArray(value) || value.length !== 2) throw new Error('그림판 크기가 깨졌습니다');
  const width = Math.trunc(finite(value[0], '그림판 너비'));
  const height = Math.trunc(finite(value[1], '그림판 높이'));
  if (width < 1 || height < 1 || width > 4096 || height > 4096) throw new Error('그림판 크기가 올바르지 않습니다');
  return [width, height];
}

function normalizePieces(value, slot, item, bones) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error('조각 목록이 깨졌습니다');
  const boneNames = new Set(bones.map(bone => bone.name));
  return value.map((piece, index) => {
    if (!piece || typeof piece !== 'object') throw new Error(`${index + 1}번째 조각이 깨졌습니다`);
    const pieceSlot = String(piece.slot || slot);
    const pieceItem = String(piece.item || item);
    const pieceName = String(piece.piece || `piece_${index + 1}`);
    const bone = String(piece.bone || defaultBoneFor(pieceSlot, pieceName, bones));
    if (!boneNames.has(bone)) throw new Error(`조각 「${piece.name || pieceName}」이 모르는 뼈 「${bone}」를 가리킵니다`);
    if (typeof piece.png !== 'string' || !piece.png.startsWith('data:image/png')) throw new Error(`조각 「${piece.name || pieceName}」의 PNG가 깨졌습니다`);
    const pos = piece.pos ? [Math.round(Number(piece.pos[0]) || 0), Math.round(Number(piece.pos[1]) || 0)] : null;
    const rot = Math.round(Number(piece.rot) || 0);
    return {
      slot: pieceSlot,
      item: pieceItem,
      piece: pieceName,
      name: String(piece.name || `${pieceSlot}_${pieceName}`),
      bone,
      zIndex: Number.isFinite(Number(piece.zIndex)) ? Math.trunc(Number(piece.zIndex)) : defaultZIndex(pieceSlot, pieceName),
      visible: piece.visible !== false,
      png: piece.png,
      ...(pos && (pos[0] !== 0 || pos[1] !== 0) ? { pos } : {}),
      ...(rot !== 0 ? { rot } : {}),
      ...(piece.presetLayerKey ? { presetLayerKey: String(piece.presetLayerKey) } : {}),
    };
  });
}

export function toProject({ canvas = currentCanvas(), slot = 'bare', item = '맨몸', basePng = null, pieces = [], bones = null, animations = null, restPose = null, presetLayers = [] } = {}) {
  const safeBones = normalizeBones(bones);
  const safeSlot = String(slot || 'bare');
  const safeItem = String(item || '맨몸');
  if (basePng != null && (typeof basePng !== 'string' || !basePng.startsWith('data:image/png'))) throw new Error('원본 PNG가 깨졌습니다');
  return {
    schema: SCHEMA,
    canvas: normalizeCanvas(canvas),
    slot: safeSlot,
    item: safeItem,
    basePng,
    pieces: normalizePieces(pieces, safeSlot, safeItem, safeBones),
    bones: safeBones,
    animations: normalizeAnimations(animations, safeBones),
    restPose: restPose == null ? createRestPose(safeBones) : normalizeRestPose(restPose),
    presetLayers: Array.isArray(presetLayers) ? presetLayers.map(layer => ({
      key: String(layer.key || ''), id: String(layer.id || 'preset'),
      name: String(layer.name || '새 프리셋'), kind: String(layer.kind || 'bare'),
      visible: layer.visible !== false,
    })) : [],
  };
}

/** 작업 파일을 모두 검사합니다. 오류가 나면 호출자는 현재 작업을 그대로 두어야 합니다. */
export function parseProject(json) {
  if (!json || json.schema !== SCHEMA) throw new Error('도트 공장 웹 뼈 애니메이션 파일이 아닙니다');
  return toProject({
    canvas: json.canvas,
    slot: json.slot,
    item: json.item,
    basePng: json.basePng,
    pieces: json.pieces,
    bones: json.bones,
    animations: json.animations,
    restPose: json.restPose,
    presetLayers: json.presetLayers,
  });
}
