const vertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const depthPars = `
uniform sampler2D depthMap;
uniform vec2 range;
float farOf(vec2 at) {
  float z = textureLod(depthMap, at, 0.0).r;
  return range.x * range.y / (range.y - z * (range.y - range.x));
}
`

const contactFragment = `
varying vec2 vUv;
uniform vec2 texel;
uniform vec2 slope;
uniform float reach;
${depthPars}
vec3 pointAt(vec2 at) {
  float far = farOf(at);
  return vec3((at * 2.0 - 1.0) * slope * far, -far);
}
void main() {
  vec3 here = pointAt(vUv);
  if (-here.z > range.y * 0.98) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec3 right = pointAt(vUv + vec2(texel.x, 0.0)) - here;
  vec3 left = here - pointAt(vUv - vec2(texel.x, 0.0));
  vec3 up = pointAt(vUv + vec2(0.0, texel.y)) - here;
  vec3 down = here - pointAt(vUv - vec2(0.0, texel.y));
  vec3 normal = normalize(cross(abs(right.z) < abs(left.z) ? right : left, abs(up.z) < abs(down.z) ? up : down));
  float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  float span = reach / (-here.z * slope.y * 2.0);
  float closed = 0.0;
  for (int index = 0; index < 14; index++) {
    float part = (float(index) + 0.5 + noise * 0.5) / 14.0;
    float angle = (float(index) + noise) * 2.39996;
    vec2 at = vUv + vec2(cos(angle) * slope.y / slope.x, sin(angle)) * span * part;
    vec3 to = pointAt(at) - here;
    float apart = dot(to, to);
    closed += max(0.0, dot(to, normal) - 0.02 * -here.z * 0.02) / (apart + 0.12) * step(apart, reach * reach * 1.6);
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - closed * 0.32 * sqrt(reach) / 1.6, 0.0, 1.0)), 1.0);
}
`

const smoothFragment = `
varying vec2 vUv;
uniform sampler2D map;
uniform vec2 texel;
${depthPars}
void main() {
  float here = farOf(vUv);
  float sum = 0.0;
  float total = 0.0;
  for (int x = -2; x <= 2; x++)
    for (int y = -2; y <= 2; y++) {
      vec2 at = vUv + vec2(float(x), float(y)) * texel;
      float share = 1.0 / (1.0 + abs(farOf(at) - here) * 6.0);
      sum += textureLod(map, at, 0.0).r * share;
      total += share;
    }
  gl_FragColor = vec4(vec3(sum / total), 1.0);
}
`

const lensPars = `
uniform float focus;
uniform float aperture;
float blurOf(float far) {
  return clamp(aperture * (1.0 - focus / far), -1.0, 1.0);
}
`

const halfFragment = `
varying vec2 vUv;
uniform sampler2D map;
uniform vec2 texel;
${depthPars}
${lensPars}
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int index = 0; index < 4; index++) {
    vec2 at = vUv + (vec2(float(index & 1), float(index >> 1)) - 0.5) * texel;
    vec3 seen = textureLod(map, at, 0.0).rgb;
    float share = 1.0 / (1.0 + max(seen.r, max(seen.g, seen.b)) * 0.4);
    sum += vec4(seen, blurOf(farOf(at))) * share;
    total += share;
  }
  gl_FragColor = sum / total;
}
`

const blurFragment = `
varying vec2 vUv;
uniform sampler2D map;
uniform vec2 spread;
uniform float taps;
void main() {
  vec4 here = texture2D(map, vUv);
  vec3 sum = here.rgb;
  float total = 1.0;
  float widest = abs(here.a);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  for (int index = 1; index < 44; index++) {
    if (float(index) >= taps) break;
    float part = sqrt(float(index) / taps);
    float angle = float(index) * 2.39996 + turn;
    vec4 there = textureLod(map, vUv + vec2(cos(angle), sin(angle)) * part * spread, 0.0);
    float reach = abs(there.a);
    float limit = there.a > here.a ? min(reach, abs(here.a) * 1.5) : reach;
    float share = smoothstep(part - 0.12, part + 0.12, limit);
    sum += there.rgb * share;
    total += share;
    widest = max(widest, limit * share);
  }
  gl_FragColor = vec4(sum / total, widest);
}
`

const downFragment = `
varying vec2 vUv;
uniform sampler2D map;
uniform vec2 texel;
uniform float threshold;
void main() {
  vec3 sum = texture2D(map, vUv).rgb * 4.0;
  sum += texture2D(map, vUv + texel).rgb + texture2D(map, vUv - texel).rgb;
  sum += texture2D(map, vUv + vec2(texel.x, -texel.y)).rgb + texture2D(map, vUv - vec2(texel.x, -texel.y)).rgb;
  sum /= 8.0;
  float peak = max(sum.r, max(sum.g, sum.b));
  gl_FragColor = vec4(sum * (threshold > 0.0 ? smoothstep(threshold, threshold * 2.4, peak) : 1.0), 1.0);
}
`

const upFragment = `
varying vec2 vUv;
uniform sampler2D map;
uniform sampler2D wide;
uniform vec2 texel;
void main() {
  vec3 sum = vec3(0.0);
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      sum += texture2D(wide, vUv + vec2(float(x), float(y)) * texel).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0) / 16.0;
  gl_FragColor = vec4(texture2D(map, vUv).rgb + sum * 0.85, 1.0);
}
`

const developFragment = `
#include <tonemapping_pars_fragment>
varying vec2 vUv;
uniform sampler2D map;
uniform sampler2D lensMap;
uniform sampler2D contactMap;
uniform sampler2D bloomMap;
uniform vec2 texel;
uniform vec4 look;
uniform float seed;
uniform vec2 spread;
void main() {
  vec4 sharp = texture2D(map, vUv);
  float bright = max(sharp.r, max(sharp.g, sharp.b));
  float shade = mix(1.0, texture2D(contactMap, vUv).r, look.y);
  sharp.rgb *= mix(shade, 1.0, smoothstep(0.9, 3.0, bright));
  vec4 soft = vec4(0.0);
  for (int index = 0; index < 9; index++)
    soft += texture2D(lensMap, vUv + vec2(float(index % 3) - 1.0, float(index / 3) - 1.0) * texel * 2.4) / 9.0;
  float mixed = smoothstep(0.7, 2.2, soft.a * spread.y);
  vec3 seen = mix(sharp.rgb, soft.rgb * mix(1.0, shade, 0.7), mixed);
  seen += texture2D(bloomMap, vUv).rgb * look.x;
  vec2 corner = (vUv - 0.5) * vec2(1.05, 0.95);
  seen *= 1.0 - look.w * smoothstep(0.12, 0.75, dot(corner, corner) * 1.9);
  seen = AgXToneMapping(seen);
  float grey = dot(seen, vec3(0.2126, 0.7152, 0.0722));
  seen = mix(vec3(grey), seen, 1.22);
  seen = clamp(seen, 0.0, 1.0);
  seen = sRGBTransferOETF(vec4(seen, 1.0)).rgb;
  seen = mix(seen, seen * seen * (3.0 - 2.0 * seen), 0.85);
  float grain = fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  seen += grain * look.z * (0.25 + 0.75 * (1.0 - abs(grey * 2.0 - 1.0)));
  gl_FragColor = vec4(clamp(seen, 0.0, 1.0), 1.0) * sharp.a;
}
`

export {
  vertex,
  contactFragment,
  smoothFragment,
  halfFragment,
  blurFragment,
  downFragment,
  upFragment,
  developFragment,
}
