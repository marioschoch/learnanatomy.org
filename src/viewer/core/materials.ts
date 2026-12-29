/**
 * The materials shared by every BatchedMesh of the atlas.
 *
 * Colour and alpha are per instance (BatchedMesh colour texture, Vector4), so one material per *pass* is enough:
 *  - opaque:      layers at 100 % — depthWrite on, drawn in three's opaque list (before anything transparent)
 *  - transparent: layers < 100 % and ghosts — depthWrite off, blended, ordered by renderOrder (= layerOrder)
 *  - depthPrepass: colorWrite off, depthWrite on. Drawn right before a transparent layer's colour pass so the
 *                 colour pass (depthFunc LessEqual) only shades the front-most surface of that layer: no
 *                 self-overlap (a muscle's back side or the muscle behind it does not darken the layer).
 *
 * All of them share ONE `clippingPlanes` array (mutated in place; three.js recompiles when the plane count changes).
 *
 * Cut surfaces: with any plane enabled the materials become DoubleSide and the fragment shader paints back faces
 * (`!gl_FrontFacing`) in a flat, unlit "cut" colour derived from the structure colour, so sections look solid
 * instead of hollow. This relies on consistent outward winding — the pipeline bakes mirrored clones with flipped
 * winding (ARCHITECTURE.md §4.4), and decodeGlb flips winding for any negative-determinant node as a safety net.
 * Without clipping we use FrontSide: cheaper, and transparent layers never show their own inside.
 *
 * Tissue look (tissue.ts): chunks whose geometry has a `tissue` attribute get an opaque/transparent pair of their
 * surface kind instead of the plain pair:
 *  - tissue: tendon and cartilage faces mixed towards the tissue colour, with lower roughness
 *  - bone:   + baked occlusion, a bone surface texture (colour variation, grain, sparse pores, as bump) and
 *            spongy bone on cut faces
 *  - muscle: + the window over the abs (rectusWindow.ts), baked occlusion and fibres (or a plain texture). The fibre field needs per-instance data (the two
 *            fibre ends from the pipeline), read from a small float texture by instance id like BatchedMesh's own
 *            matrices; every muscle chunk therefore owns its pair (same program, own uniform).
 * The textures sample one small 3D noise texture (detailNoise.ts) in body space, so the pattern sticks to the
 * structure when exploding. Other chunks keep the plain shaders, so they need neither the attribute nor the math.
 */
import {
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  FrontSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RGBAFormat,
  Vector2,
  Vector4,
} from 'three';
import type { Data3DTexture, IUniform, Material, Plane, Side, Texture } from 'three';
import { CELLS, createDetailNoise } from './detailNoise';
import {
  BONE_SURFACE,
  CARTILAGE,
  DETAIL_FADE,
  FIBRES,
  look,
  MUSCLE,
  OCCLUSION,
  SHEEN,
  SPONGY,
  TENDON,
  TISSUE_EDGE,
} from './tissue';
import type { Look, SurfaceKind } from './tissue';
import { APONEUROSIS, RECTUS_LAYER, WINDOW_INSET } from './rectusWindow';

/** Brightness of the flat cut colour relative to the structure colour. */
export const CUT_SHADE = 0.68;

const glslFloat = (v: number) => v.toFixed(4);
/** Lengths in metres need more digits (pore depth ≈ 6e-5). */
const glslLength = (v: number) => v.toExponential(4);
const glslVec3 = (r: number, g: number, b: number) =>
  `vec3( ${glslFloat(r)}, ${glslFloat(g)}, ${glslFloat(b)} )`;
function glslColor(hex: string): string {
  const c = new Color(hex); // linear working space, like the instance colours
  return glslVec3(c.r, c.g, c.b);
}

interface Features {
  tissue: boolean;
  /** Colour factor at full occlusion (linear RGB); null = baked occlusion off. */
  occlusion: readonly [number, number, number] | null;
  bone: boolean;
  fibres: boolean;
  /** Muscle chunks: the window over the abs and the aponeuroses of the flat abdominal muscles (rectusWindow.ts). */
  layers: boolean;
}

const OCCLUSION_OF: Partial<Record<SurfaceKind, readonly [number, number, number]>> = {
  bone: OCCLUSION.bone,
  muscle: OCCLUSION.muscle,
};

function featuresOf(kind: SurfaceKind, l: Look): Features {
  return {
    tissue: kind !== 'plain',
    occlusion: l.occlusion ? (OCCLUSION_OF[kind] ?? null) : null,
    bone: kind === 'bone' && l.bone,
    fibres: kind === 'muscle' && l.fibres,
    layers: kind === 'muscle',
  };
}

const programKey = (f: Features) =>
  f.tissue
    ? `atlas-tissue-v3${f.occlusion ? '-occlusion' : ''}${f.bone ? '-bone' : ''}${f.fibres ? '-fibres' : ''}${f.layers ? '-layers' : ''}`
    : 'atlas-cut-v1';

// ------------------------------------------------------------------------------------------------ vertex

function vertexPars(f: Features): string {
  return [
    '#include <common>',
    'attribute vec4 tissue;',
    'varying vec3 vTissue;',
    ...(f.bone ? ['varying vec3 vDetailPos;', 'varying vec3 vDetailOffset;'] : []),
    ...(f.layers ? [LAYER_VERTEX_PARS] : []),
    ...(f.fibres ? ['varying vec4 vFibre;'] : []),
  ].join('\n');
}

const LAYER_VERTEX_PARS = /* glsl */ `uniform highp sampler2D fibreEnds;
varying vec3 vBody;
flat varying float vLayer;
flat varying float vTint;`;

/**
 * Second texel w of the instance (createFibreEnds): whole part = layer code (0 = none, else see rectusWindow.ts),
 * fraction = strength of its highlight tint.
 */
const LAYER_VERTEX = /* glsl */ `
	vBody = position;
	vLayer = 0.0;
	vTint = 0.0;
	#ifdef USE_BATCHING
		int layerTexel = int( getIndirectIndex( gl_DrawID ) ) * 2 + 1;
		int layerSize = textureSize( fibreEnds, 0 ).x;
		vLayer = texelFetch( fibreEnds, ivec2( layerTexel % layerSize, layerTexel / layerSize ), 0 ).w;
		vTint = fract( vLayer );
		vLayer = floor( vLayer );
	#endif`;

const BONE_VERTEX = /* glsl */ `
	vDetailPos = position;
	#ifdef USE_BATCHING
		vDetailOffset = batchingMatrix[ 3 ].xyz;
	#else
		vDetailOffset = vec3( 0.0 );
	#endif`;

/**
 * Fibre direction (tissue.ts FIBRES): the fibre through a point is the circular arc through both ends a and b in
 * the plane of the a–b axis and the point. With x along the axis from the midpoint, rho the distance from the axis
 * and h half the a–b distance, that circle's centre lies at c on the rho axis, and the arc's tangent is
 * perpendicular to the radius. It is laid flat onto the surface. w = 0 (no ends): no direction, plain texture.
 */
const FIBRE_VERTEX = /* glsl */ `
	vFibre = vec4( 0.0 );
	#ifdef USE_BATCHING
		vec4 fibreA = texelFetch( fibreEnds, ivec2( ( layerTexel - 1 ) % layerSize, ( layerTexel - 1 ) / layerSize ), 0 );
		if ( fibreA.w > 0.5 ) {
			vec3 fibreB = texelFetch( fibreEnds, ivec2( layerTexel % layerSize, layerTexel / layerSize ), 0 ).xyz;
			float fibreH = 0.5 * distance( fibreA.xyz, fibreB );
			vec3 fibreAxis = ( fibreB - fibreA.xyz ) / max( 2.0 * fibreH, 1e-6 );
			vec3 fibreRel = position - 0.5 * ( fibreA.xyz + fibreB );
			float fibreX = dot( fibreRel, fibreAxis );
			vec3 fibreR = fibreRel - fibreX * fibreAxis;
			float fibreRho = max( length( fibreR ), 1e-5 );
			float fibreC = ( fibreX * fibreX + fibreRho * fibreRho - fibreH * fibreH ) / ( 2.0 * fibreRho );
			vec3 fibreT = normalize( fibreAxis * ( fibreRho - fibreC ) - fibreR * ( fibreX / fibreRho ) );
			fibreT -= normal * dot( fibreT, normal );
			vFibre = vec4( fibreT, 1.0 ) * smoothstep( 0.05, 0.3, length( fibreT ) );
		}
	#endif`;

function vertexMain(f: Features): string {
  return `#include <begin_vertex>
	vTissue = tissue.xyz;${f.bone ? BONE_VERTEX : ''}${f.layers ? LAYER_VERTEX : ''}${f.fibres ? FIBRE_VERTEX : ''}`;
}

// ------------------------------------------------------------------------------------------------ fragment

function fragmentPars(f: Features): string {
  return [
    '#include <common>',
    'varying vec3 vTissue;',
    ...(f.bone || f.fibres ? ['uniform highp sampler3D detailNoise;'] : []),
    ...(f.bone ? ['varying vec3 vDetailPos;', 'varying vec3 vDetailOffset;'] : []),
    ...(f.fibres ? ['varying vec4 vFibre;'] : []),
    ...(f.layers ? [LAYER_FRAGMENT_PARS] : []),
  ].join('\n');
}

/**
 * The window over the abs (rectusWindow.ts): x = distance to the rectus outline in metres (positive inside),
 * y = depth behind which nothing is removed. `sheathOpen` says per body side (x = left, y = right) whether the
 * rectus is visible.
 */
const LAYER_FRAGMENT_PARS = /* glsl */ `uniform highp sampler2D rectusWindow;
uniform vec4 rectusFrame;
uniform vec2 sheathOpen;
varying vec3 vBody;
flat varying float vLayer;
flat varying float vTint;
vec2 rectusAt( vec3 p ) {
	return texture2D( rectusWindow, ( p.xy - rectusFrame.xy ) * rectusFrame.zw ).xy * vec2( 0.01, 1.0 );
}`;

const WINDOW_DISCARD = /* glsl */ `
	bool sheath = vLayer > 0.5 && vLayer < ${glslFloat(RECTUS_LAYER - 0.5)};
	vec2 rectusMap = sheath ? rectusAt( vBody ) : vec2( 0.0 );
	if ( sheath && ( vBody.x > 0.0 ? sheathOpen.x : sheathOpen.y ) > 0.5 && rectusMap.x > ${glslFloat(WINDOW_INSET)} && vBody.z > rectusMap.y ) discard;`;

const aponeurosisVec = (a: (typeof APONEUROSIS)[number]) => glslVec3(a.width, a.soft, a.below);
/** Muscle belly → aponeurosis of the three flat abdominal muscles. */
const APONEUROSIS_MASK = /* glsl */ `
	if ( sheath ) {
		vec3 apon = vLayer < 1.5 ? ${aponeurosisVec(APONEUROSIS[0])}
			: vLayer < 2.5 ? ${aponeurosisVec(APONEUROSIS[1])}
			: ${aponeurosisVec(APONEUROSIS[2])};
		float flatTendon = smoothstep( - apon.x - apon.y, - apon.x, rectusMap.x );
		flatTendon = max( flatTendon, 1.0 - smoothstep( apon.z - 0.02, apon.z + 0.015, vBody.y ) );
		tissueRaw.x = max( tissueRaw.x, vBody.z > 0.0 ? flatTendon : 0.0 );
	}`;

/**
 * The detail is computed only where it is visible: the texture lookups sit in a branch on the fade, so they take
 * explicit gradients (implicit ones are undefined inside non-uniform control flow), and the derivatives the bump
 * and the fade need are taken outside it.
 */
const DETAIL_FUNCTIONS = /* glsl */ `
// Noise cells per pixel for coordinate q with screen derivatives dqx, dqy.
float detailCells( vec3 dqx, vec3 dqy ) {
	return length( abs( dqx ) + abs( dqy ) ) * ${glslFloat(CELLS)};
}
// 1 while the noise cells span a few pixels, 0 once they would only shimmer (zoomed out).
float detailFade( float cells ) {
	return 1.0 - smoothstep( ${glslFloat(DETAIL_FADE[0])}, ${glslFloat(DETAIL_FADE[1])}, cells );
}
// three's perturbNormalArb with a procedural height (view-space metres).
vec3 detailNormal( vec3 surfPos, vec3 surfNorm, float height, float faceDir ) {
	vec3 sx = dFdx( surfPos );
	vec3 sy = dFdy( surfPos );
	vec3 r1 = cross( sy, surfNorm );
	vec3 r2 = cross( surfNorm, sx );
	float det = dot( sx, r1 ) * faceDir;
	vec3 grad = sign( det ) * ( dFdx( height ) * r1 + dFdy( height ) * r2 );
	return normalize( abs( det ) * surfNorm - grad );
}
`;

/**
 * Spongy bone (tissue.ts SPONGY) on the cut face. A back face seen through a cut lies behind the cutting plane,
 * so the pattern is sampled where the view ray crosses the plane: the last plane it crosses before the fragment
 * (perspective camera at the view-space origin), in body space without the explode offset.
 */
const SPONGY_FUNCTIONS = /* glsl */ `
#if NUM_CLIPPING_PLANES > 0
vec3 cutPoint() {
	vec3 frag = - vViewPosition;
	float best = 0.0;
	for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
		vec4 plane = clippingPlanes[ i ];
		float t = - plane.w / dot( frag, plane.xyz );
		if ( t > best && t < 1.0 ) best = t;
	}
	vec3 view = frag * ( best > 0.0 ? best : 1.0 );
	return transpose( mat3( viewMatrix ) ) * ( view - viewMatrix[ 3 ].xyz ) - vDetailOffset;
}
vec3 spongyCut( vec3 base ) {
	vec3 q = cutPoint() / ${glslLength(SPONGY.period)};
	float walls = 1.0 - smoothstep( ${glslFloat(SPONGY.wall)}, ${glslFloat(SPONGY.wall + SPONGY.soft)}, texture( detailNoise, q ).a );
	vec3 marrow = mix( base, ${glslColor(SPONGY.marrow)}, ${glslFloat(SPONGY.marrowMix)} ) * ${glslFloat(SPONGY.marrowShade)};
	vec3 spongy = mix( marrow, base * 0.92, walls );
	return mix( base * ${glslFloat(CUT_SHADE)}, spongy, detailFade( detailCells( dFdx( q ), dFdy( q ) ) ) );
}
#endif
`;

const TISSUE_RAW = /* glsl */ `
	// Cut faces show the structure colour: the tissue under this pixel is the far side's, not the cut's.
	vec3 cutBase = diffuseColor.rgb;
	float detailHeight = 0.0;
	vec2 tissueRaw = vTissue.xy;`;

const tissueColor = (f: Features) => /* glsl */ `
	// Tendon (x) and cartilage (y) faces of the source → pale tissue colour (see tissue.ts).
	vec2 tissueMask = smoothstep( ${glslFloat(TISSUE_EDGE[0])}, ${glslFloat(TISSUE_EDGE[1])}, tissueRaw );
	diffuseColor.rgb = mix( diffuseColor.rgb, ${glslColor(TENDON.color)}, tissueMask.x * ${glslFloat(TENDON.mix)}${f.layers ? ' * ( 1.0 - vTint )' : ''} );
	diffuseColor.rgb = mix( diffuseColor.rgb, ${glslColor(CARTILAGE.color)}, tissueMask.y * ${glslFloat(CARTILAGE.mix)} );`;

const occlusionColor = (f: Features) => /* glsl */ `
	// Baked creases and hollows (_TISSUE B), tinted: light that reaches a crease has bounced off the same tissue.
	float occlusion = min( vTissue.z * ${glslFloat(255 / OCCLUSION.steps)}, 1.0 );${
    f.layers
      ? /* glsl */ `
	// The bake saw the contents of the rectus sheath under the closed sheath; the window shows them in the open.
	if ( vLayer > ${glslFloat(RECTUS_LAYER - 0.5)} ) occlusion *= ${glslFloat(OCCLUSION.sheathed)};`
      : ''
  }
	diffuseColor.rgb *= mix( vec3( 1.0 ), ${glslVec3(...f.occlusion!)}, occlusion );`;

const BONE_COLOR = /* glsl */ `
	{
		// Bone surface (tissue.ts BONE_SURFACE): soft colour variation and stains, uneven surface, fine grain and
		// sparse pores (cartilage stays smooth).
		vec4 coarse = texture( detailNoise, vDetailPos / ${glslLength(BONE_SURFACE.blotchPeriod)} + vec3( 0.31, 0.47, 0.13 ) );
		float warm = ( coarse.g - 0.5 ) * ${glslFloat(2 * BONE_SURFACE.warmth)};
		diffuseColor.rgb *= ( 1.0 + ( coarse.r - 0.5 ) * ${glslFloat(2 * BONE_SURFACE.blotch)} ) * vec3( 1.0 + 0.5 * warm, 1.0, 1.0 - warm );
		float bony = 1.0 - tissueMask.y;
		vec3 midQ = vDetailPos / ${glslLength(BONE_SURFACE.midPeriod)} + vec3( 0.71, 0.19, 0.43 );
		vec3 midQx = dFdx( midQ );
		vec3 midQy = dFdy( midQ );
		float midDetail = detailFade( detailCells( midQx, midQy ) ) * bony;
		if ( midDetail > 0.0 ) {
			vec4 mid = textureGrad( detailNoise, midQ, midQx, midQy );
			float stain = smoothstep( 0.45, 0.8, 0.45 * mid.g + 0.55 * coarse.r ) * midDetail;
			diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * ${glslColor(BONE_SURFACE.stain)}, stain * ${glslFloat(BONE_SURFACE.stainMix)} );
			diffuseColor.rgb *= 1.0 + ( mid.r - 0.5 ) * midDetail * ${glslFloat(2 * BONE_SURFACE.mid)};
			detailHeight = ( mid.r - 0.5 ) * midDetail * ${glslLength(BONE_SURFACE.midDepth)};
		}
		vec3 boneQ = vDetailPos / ${glslLength(BONE_SURFACE.period)};
		vec3 boneQx = dFdx( boneQ );
		vec3 boneQy = dFdy( boneQ );
		float boneDetail = detailFade( detailCells( boneQx, boneQy ) ) * bony;
		if ( boneDetail > 0.0 ) {
			vec4 fine = textureGrad( detailNoise, boneQ, boneQx, boneQy );
			float pore = ( 1.0 - smoothstep( ${glslFloat(BONE_SURFACE.pores * 0.5)}, ${glslFloat(BONE_SURFACE.pores)}, fine.b ) ) * boneDetail;
			float grain = ( fine.r - 0.5 ) * boneDetail;
			diffuseColor.rgb *= ( 1.0 - pore * ${glslFloat(BONE_SURFACE.poreDarken)} ) * ( 1.0 + grain * ${glslFloat(2 * BONE_SURFACE.grain)} );
			detailHeight += ( grain - pore ) * ${glslLength(BONE_SURFACE.depth)};
		}
	}`;

/**
 * Streaks along the fibre direction from the vertex shader (tissue.ts FIBRES): the noise averaged over a short
 * line along the fibre, so the streaks follow the surface of any muscle, flat or round (line integral
 * convolution). Two scales that fade out one by one when zooming out: fibre bundles stay visible on the whole
 * body, single fibres only close up. Computed before the tendon mask, which they feather.
 */
const FIBRE_FUNCTIONS = /* glsl */ `
// Noise axes turned away from the body axes: fibres that run along the noise lattice would show it as dotted rows.
const mat3 fibreTurn = mat3( 0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6 );
float fibreStreak( vec3 q, vec3 qx, vec3 qy, vec3 along ) {
	float sum = 0.0;
	for ( int i = 0; i < ${FIBRES.samples}; i ++ ) {
		vec4 n = textureGrad( detailNoise, q + along * ( float( i ) - ${glslFloat((FIBRES.samples - 1) / 2)} ), qx, qy );
		sum += n.r;
	}
	return ( sum / ${glslFloat(FIBRES.samples)} - 0.5 ) * ${glslFloat(FIBRES.gain)};
}
`;
const FIBRE_FIELD = /* glsl */ `
	float fibreW = min( length( vFibre.xyz ) * 4.0, 1.0 ) * step( 0.01, vFibre.w );
	float streak = 0.0;
	{
		vec3 fibreDir = fibreW > 0.0 ? fibreTurn * normalize( vFibre.xyz ) : vec3( 0.0 );
		vec3 fibreQ = fibreTurn * vBody / ${glslLength(FIBRES.period)};
		vec3 fibreQx = dFdx( fibreQ );
		vec3 fibreQy = dFdy( fibreQ );
		float fibreCells = detailCells( fibreQx, fibreQy );
		float bundleFade = detailFade( fibreCells * ${glslFloat(FIBRES.bundle)} );
		if ( bundleFade > 0.0 ) {
			vec3 along = fibreDir * ${glslFloat(FIBRES.step / CELLS)};
			streak = fibreStreak( fibreQ * ${glslFloat(FIBRES.bundle)} + vec3( 0.13, 0.57, 0.29 ), fibreQx * ${glslFloat(FIBRES.bundle)}, fibreQy * ${glslFloat(FIBRES.bundle)}, along ) * bundleFade * ${glslFloat(FIBRES.weights[0])};
			float fibreDetail = detailFade( fibreCells ) * fibreW * ( 1.0 - 0.7 * smoothstep( 0.9, 1.0, tissueRaw.x ) );
			if ( fibreDetail > 0.0 ) {
				float fine = fibreStreak( fibreQ, fibreQx, fibreQy, along ) * ${glslFloat(FIBRES.weights[1])} * fibreDetail;
				streak += fine;
				detailHeight = fine * ${glslLength(FIBRES.depth)};
			}
		}
	}`;

/** The belly runs out into its tendon in streaks instead of along a smooth line. */
const FIBRE_FEATHER = /* glsl */ `
	tissueRaw.x = clamp( tissueRaw.x + streak * ${glslFloat(FIBRES.feather)} * 4.0 * tissueRaw.x * ( 1.0 - tissueRaw.x ), 0.0, 1.0 );`;

const FIBRE_COLOR = /* glsl */ `
	{
		// Pale connective tissue between dark red fibres; on tendons and pale structures only a faint grain.
		float belly = clamp( ( diffuseColor.r - diffuseColor.g ) * 4.0, 0.0, 1.0 ) * ( 1.0 - tissueMask.x );
		float amount = mix( ${glslFloat(FIBRES.plain.contrast)}, 1.0, fibreW );
		float pale = smoothstep( 0.0, 0.42, streak ) * amount;
		float dark = smoothstep( 0.0, 0.42, - streak ) * amount;
		diffuseColor.rgb = mix( diffuseColor.rgb, ${glslColor(MUSCLE.pale)}, pale * belly * ${glslFloat(FIBRES.pale)} );
		diffuseColor.rgb *= 1.0 - dark * mix( ${glslFloat(FIBRES.tendonGrain)}, ${glslFloat(FIBRES.dark)}, belly );
	}`;

function colorChunk(f: Features): string {
  return [
    f.layers ? WINDOW_DISCARD : '',
    '\n\t#include <color_fragment>',
    TISSUE_RAW,
    f.layers ? APONEUROSIS_MASK : '',
    f.fibres ? FIBRE_FIELD + FIBRE_FEATHER : '',
    tissueColor(f),
    f.fibres ? FIBRE_COLOR : '',
    f.bone ? BONE_COLOR : '',
    f.occlusion ? occlusionColor(f) : '',
  ].join('');
}

const tissueRoughness = (f: Features) => /* glsl */ `#include <roughnessmap_fragment>${
  f.layers
    ? `
	roughnessFactor = ${glslFloat(MUSCLE.roughness)};`
    : ''
}
	roughnessFactor = mix( roughnessFactor, ${glslFloat(TENDON.roughness)}, tissueMask.x );
	roughnessFactor = mix( roughnessFactor, ${glslFloat(CARTILAGE.roughness)}, tissueMask.y );`;

const DETAIL_NORMAL = /* glsl */ `
	normal = detailNormal( - vViewPosition, normal, detailHeight, faceDirection );`;

/** Thin fascia over the muscles: surfaces turn paler towards the silhouette (tissue.ts SHEEN). */
const FASCIA_SHEEN = /* glsl */ `
	{
		float facing = clamp( dot( normalize( vViewPosition ), normal ), 0.0, 1.0 );
		diffuseColor.rgb = mix( diffuseColor.rgb, ${glslColor(SHEEN.color)}, pow( 1.0 - facing, ${glslFloat(SHEEN.power)} ) * ${glslFloat(SHEEN.mix)} );
	}`;

const occlusionSpecular = /* glsl */ `#include <aomap_fragment>
	reflectedLight.directSpecular *= 1.0 - occlusion * ${glslFloat(OCCLUSION.specular)};
	reflectedLight.indirectSpecular *= 1.0 - occlusion * ${glslFloat(OCCLUSION.specular)};`;

function cutChunk(f: Features): string {
  if (f.bone) {
    return /* glsl */ `#include <opaque_fragment>
	// Back face visible through a clipping plane → cut colour, spongy bone (see materials.ts).
	#if NUM_CLIPPING_PLANES > 0
		vec3 cutColor = spongyCut( cutBase );
	#else
		vec3 cutColor = cutBase * ${glslFloat(CUT_SHADE)};
	#endif
	if ( ! gl_FrontFacing ) gl_FragColor.rgb = cutColor;`;
  }
  return /* glsl */ `#include <opaque_fragment>
	// Back face visible through a clipping plane → flat cut colour (see materials.ts).
	if ( ! gl_FrontFacing ) {
		gl_FragColor.rgb = ${f.tissue ? 'cutBase' : 'diffuseColor.rgb'} * ${glslFloat(CUT_SHADE)};
	}`;
}

function atlasShader<T extends Material>(m: T, f: Features, uniforms: Record<string, IUniform>): T {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (f.tissue) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', vertexPars(f))
        .replace('#include <begin_vertex>', vertexMain(f));
      let frag = shader.fragmentShader
        .replace('#include <common>', fragmentPars(f))
        .replace('#include <color_fragment>', colorChunk(f))
        .replace('#include <roughnessmap_fragment>', tissueRoughness(f));
      if (f.bone || f.fibres) {
        frag = frag.replace(
          'void main() {',
          `${DETAIL_FUNCTIONS}${f.bone ? SPONGY_FUNCTIONS : ''}${f.fibres ? FIBRE_FUNCTIONS : ''}void main() {`,
        );
      }
      const normal = `${f.bone || f.fibres ? DETAIL_NORMAL : ''}${f.layers ? FASCIA_SHEEN : ''}`;
      if (normal)
        frag = frag.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${normal}`);
      if (f.occlusion) frag = frag.replace('#include <aomap_fragment>', occlusionSpecular);
      shader.fragmentShader = frag;
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', cutChunk(f));
  };
  const key = programKey(f);
  m.customProgramCacheKey = () => key;
  return m;
}

/** Depth pre-pass of a muscle chunk: the same window, or the sheath would hide the rectus from the colour pass. */
function windowedPrepass(m: MeshBasicMaterial, uniforms: Record<string, IUniform>): MeshBasicMaterial {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LAYER_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${LAYER_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LAYER_FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', `${WINDOW_DISCARD}\n\t#include <color_fragment>`);
  };
  m.customProgramCacheKey = () => 'atlas-prepass-layers-v1';
  return m;
}

/**
 * Per-instance data of a muscle chunk, read by the vertex shader by instance id: texel 2i = (a, 1),
 * texel 2i + 1 = (b, layer) with the fibre ends a and b; zeros for instances without ends (plain texture).
 * `layers`: rectusWindow.ts layer code per instance; `setInstanceTint` adds the highlight strength to it.
 */
export function createFibreEnds(
  ends: readonly (readonly number[] | undefined)[],
  layers: readonly number[] = [],
): DataTexture {
  const size = Math.max(1, Math.ceil(Math.sqrt(ends.length * 2)));
  const data = new Float32Array(size * size * 4);
  ends.forEach((e, i) => {
    if (e?.length === 6) data.set([e[0]!, e[1]!, e[2]!, 1, e[3]!, e[4]!, e[5]!, 0], i * 8);
    data[i * 8 + 7] = layers[i] ?? 0;
  });
  const tex = new DataTexture(data, size, size, RGBAFormat, FloatType);
  tex.name = 'atlas-fibre-ends';
  tex.needsUpdate = true;
  return tex;
}

/** Highlight strength (0..1) of an instance, so that its pale tendons take the tint as well. */
export function setInstanceTint(tex: DataTexture, instanceId: number, layer: number, tint: number): void {
  const data = tex.image.data as Float32Array;
  const value = Math.fround(layer + Math.min(tint, 0.99));
  if (data[instanceId * 8 + 7] === value) return;
  data[instanceId * 8 + 7] = value;
  tex.needsUpdate = true;
}

/** Materials of one surface kind. */
export interface SurfacePair {
  readonly opaque: MeshStandardMaterial;
  readonly transparent: MeshStandardMaterial;
  readonly prepass: MeshBasicMaterial;
}

/** Uniforms of a muscle chunk's window over the abs; the chunk updates `sheathOpen.value` in place. */
export interface LayerUniforms extends Record<string, IUniform> {
  rectusWindow: IUniform<Texture | null>;
  /** Grid origin (x, y) and 1 / grid size. */
  rectusFrame: IUniform<Vector4>;
  /** Rectus visible: x = left, y = right side of the body. */
  sheathOpen: IUniform<Vector2>;
}

export function createLayerUniforms(): LayerUniforms {
  return {
    rectusWindow: { value: null },
    rectusFrame: { value: new Vector4(0, 0, 1, 1) },
    sheathOpen: { value: new Vector2(0, 0) },
  };
}

export class AtlasMaterials {
  /** Shared by all materials; mutate in place via `setPlanes`. */
  readonly planes: Plane[] = [];
  /** The plain pair (chunks without `tissue`). */
  readonly opaque: MeshStandardMaterial;
  readonly transparent: MeshStandardMaterial;
  readonly depthPrepass: MeshBasicMaterial;
  private readonly shared = new Map<SurfaceKind, SurfacePair>();
  /** Pairs owned by one chunk (muscle chunks with fibres), freed by `release`. */
  private readonly owned = new Set<SurfacePair>();
  private noise: Data3DTexture | null = null;

  constructor(private readonly lookOf: () => Look = look) {
    this.depthPrepass = this.createPrepass();
    const plain = this.createPair('plain');
    this.shared.set('plain', plain);
    this.opaque = plain.opaque;
    this.transparent = plain.transparent;
  }

  private createPrepass(): MeshBasicMaterial {
    const m = new MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      // In the transparent list, so it is ordered between layers by renderOrder (an opaque pre-pass would run
      // before the inner transparent layers and hide them).
      transparent: true,
      clippingPlanes: this.planes,
      // Push the pre-pass depth back a hair so the colour pass of the same surface reliably passes LessEqual.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    m.name = 'atlas-depth-prepass';
    m.side = this.planes.length > 0 ? DoubleSide : FrontSide;
    return m;
  }

  private createPair(kind: SurfaceKind, fibreEnds?: Texture, layers = createLayerUniforms()): SurfacePair {
    const f = featuresOf(kind, this.lookOf());
    const uniforms: Record<string, IUniform> = {};
    if (f.bone || f.fibres) uniforms.detailNoise = { value: (this.noise ??= createDetailNoise()) };
    if (f.layers) Object.assign(uniforms, layers, { fibreEnds: { value: fibreEnds ?? null } });
    const side = this.planes.length > 0 ? DoubleSide : FrontSide;
    const common = { color: 0xffffff, roughness: 0.55, metalness: 0, clippingPlanes: this.planes, side };
    const suffix = kind === 'plain' ? '' : `-${kind}`;
    const opaque = atlasShader(new MeshStandardMaterial(common), f, uniforms);
    opaque.name = `atlas-opaque${suffix}`;
    const transparent = atlasShader(
      new MeshStandardMaterial({ ...common, transparent: true, depthWrite: false }),
      f,
      uniforms,
    );
    transparent.name = `atlas-transparent${suffix}`;
    const prepass = f.layers ? windowedPrepass(this.createPrepass(), uniforms) : this.depthPrepass;
    return { opaque, transparent, prepass };
  }

  /** Whether chunks of this kind need their own per-instance texture (createFibreEnds) for `surfaces`. */
  needsInstanceData(kind: SurfaceKind): boolean {
    return featuresOf(kind, this.lookOf()).layers;
  }

  /**
   * Materials for a chunk. Muscle chunks get a new pair bound to their `fibreEnds` and `layers`; the chunk owns it
   * and frees it with `release`. Every other kind shares one pair.
   */
  surfaces(kind: SurfaceKind, fibreEnds?: Texture, layers?: LayerUniforms): SurfacePair {
    if (this.needsInstanceData(kind)) {
      const pair = this.createPair(kind, fibreEnds, layers);
      this.owned.add(pair);
      return pair;
    }
    let pair = this.shared.get(kind);
    if (!pair) {
      pair = this.createPair(kind);
      this.shared.set(kind, pair);
    }
    return pair;
  }

  /** Free a chunk's own pair (no-op for shared pairs). */
  release(pair: SurfacePair): void {
    if (!this.owned.delete(pair)) return;
    pair.opaque.dispose();
    pair.transparent.dispose();
    pair.prepass.dispose();
  }

  get all(): Material[] {
    const out: Material[] = [];
    for (const p of this.shared.values()) out.push(p.opaque, p.transparent);
    for (const p of this.owned) out.push(p.opaque, p.transparent, p.prepass);
    out.push(this.depthPrepass);
    return out;
  }

  get side(): Side {
    return this.opaque.side;
  }

  /** Replace the active clipping planes (keeps the shared array identity). */
  setPlanes(planes: readonly Plane[]): void {
    this.planes.length = 0;
    this.planes.push(...planes);
    const side = planes.length > 0 ? DoubleSide : FrontSide;
    for (const m of this.all) {
      if (m.side !== side) {
        m.side = side;
        m.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const m of this.all) m.dispose();
    this.noise?.dispose();
  }
}
