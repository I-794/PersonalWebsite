// All GLSL for the scene. Units: the storm is modelled in kilometres, the road in metres.
// Axes: x = right (east), y = up, z = into the screen (north).

export const VERT = `#version 300 es
in vec2 a;
out vec2 uv;
void main(){ uv = a * .5 + .5; gl_Position = vec4(a, 0., 1.); }`;

// Builds a tileable 3D noise volume, one slice at a time.
// r: billowy Perlin-Worley, g: Worley fbm, b: fine Worley, a: smooth value fbm
export const NOISE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform float uZ;
vec3 h3(vec3 p){ uvec3 q = uvec3(ivec3(p)) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (q.x ^ q.y ^ q.z); q = n * uvec3(1597334673u, 3812015801u, 2798796415u);
  return vec3(q) * (1. / 4294967295.); }
float worley(vec3 p, float f){ p *= f; vec3 i = floor(p), w = p - i; float d = 9.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){
    vec3 c = vec3(x,y,z); vec3 r = c + h3(mod(i + c, f)) - w; d = min(d, dot(r,r)); }
  return clamp(1. - sqrt(d), 0., 1.); }
float value(vec3 p, float f){ p *= f; vec3 i = floor(p), w = p - i; w = w*w*w*(w*(w*6.-15.)+10.);
  #define H(a) h3(mod(i + a, f)).x
  return mix(mix(mix(H(vec3(0,0,0)),H(vec3(1,0,0)),w.x),mix(H(vec3(0,1,0)),H(vec3(1,1,0)),w.x),w.y),
             mix(mix(H(vec3(0,0,1)),H(vec3(1,0,1)),w.x),mix(H(vec3(0,1,1)),H(vec3(1,1,1)),w.x),w.y),w.z); }
void main(){ vec3 p = vec3(uv, uZ);
  float v = value(p,4.)*.5 + value(p,8.)*.25 + value(p,16.)*.15 + value(p,32.)*.1;
  float w1 = worley(p,4.)*.6 + worley(p,8.)*.28 + worley(p,16.)*.12;
  float w2 = worley(p,8.)*.6 + worley(p,16.)*.28 + worley(p,32.)*.12;
  o = vec4(clamp(mix(v, 1., w1*.55)*1.35 - .42, 0., 1.), w1, w2, v); }`;

// The supercell. Written to a small buffer: each frame traces 1/16th of the pixels.
export const STORM = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler3D uN;
uniform vec4 uWin;      // tan-space window (x0, y0, x1, y1)
uniform vec2 uRes, uSub;// full storm buffer size, sub-pixel for this phase
uniform vec3 uStorm;    // storm centre relative to the camera, km
uniform vec3 uSun; uniform vec3 uSunHi, uSunLo, uAmb, uGlow, uHaze, uRain;
uniform float uTime, uShade, uFrame; // uShade: height (km) of the earth's shadow
uniform vec4 uFlash; uniform int uSteps;

const float BASE = 1.3;
const float TROP = 12.2;

float sat(float x){ return clamp(x, 0., 1.); }
float smax(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h*h*k*.25; }

// Signed "how far inside the cloud" in km, before detail noise. amp = how lumpy it should be.
float form(vec3 p, out float amp){
  float y = p.y;
  vec2 c = p.xz - vec2(.09 * (y - BASE), 0.);        // the updraft leans downshear
  float r = length(c);
  float phi = atan(c.y, c.x);
  // Main updraft. Low levels are laminar and stacked in a slow helix, the way a
  // mesocyclone looks; higher up it turns into hard cauliflower.
  float low = 1. - smoothstep(3.6, 6.4, y);
  float warp = texture(uN, vec3(c * .035, y * .05)).a;
  float s = fract(y / 1.12 - phi / 6.28318 + warp * 1.1);
  float plate = smoothstep(0., .45, s) * (1. - smoothstep(.6, 1., s));
  float R = 3.7 + 2.0 * exp(-pow((y - 1.9) / 1.5, 2.)) + (.25 + .75 * warp) * .85 * plate * low
          + 3.0 * smoothstep(8.8, 12.4, y) - .5 * exp(-pow((y - 6.8) / 1.6, 2.));
  float top = TROP + 3.3 * exp(-r * r / 9.);        // overshooting top
  float tower = min(R - r, min((y - BASE) * 1.6, (top - y) * 1.0));
  amp = mix(1.25, .5, low);
  if(y > 11.6 && r < 5.) amp = 1.0;

  // Anvil: spreads downwind to the right, with a short crisp backsheared edge on the left
  vec2 av = vec2(dot(p.xz, vec2(.86, .51)), dot(p.xz, vec2(-.51, .86)));
  vec2 q = (av - vec2(20., 1.5)) / vec2(27.5, 13.5);
  float e = (1. - length(q)) * 10.;
  float rr = length(p.xz);
  float thick = .5 + 2.1 * exp(-rr / 6.5);
  float mam = (texture(uN, vec3(p.xz * .045, .31)).g - .45) * 1.5 * smoothstep(5., 10., rr) * (1. - smoothstep(20., 30., rr));
  float anvil = min(min(TROP - y, y - (TROP - thick) + mam), e);
  float d = smax(tower, anvil, .9);
  amp = mix(amp, .42, smoothstep(-.6, .4, anvil - tower) * smoothstep(3.5, 5.5, r));

  // Flanking line: towers stepping up into the updraft from the southwest
  vec2 u = vec2(-.945, -.327); vec2 f = p.xz - vec2(-2.6, -.6);
  float along = dot(f, u), off = dot(f, vec2(-u.y, u.x));
  if(along > -3.5 && y < 10.5){
    float flank = -9.;
    for(int i = 0; i < 5; i++){
      float fi = float(i), h = 9.4 - fi * 1.62 + (i == 2 ? .5 : 0.), w = 2.7 - fi * .29;
      vec3 e3 = vec3(along - 1.2 - fi * 3.05, y - (BASE + .32 * (h - BASE)), off + .5 * sin(fi * 2.4)) / vec3(w, .68 * (h - BASE), w * .95);
      flank = max(flank, (1. - length(e3)) * w);
    }
    float deck = min(1.5 - abs(off) - .05 * along, min(BASE + 1.1 - y, min(along + 2., 14.5 - along) * .5));
    flank = min(smax(flank, deck, .8), (y - BASE) * 1.6);
    if(flank > d - .2){ amp = mix(.5, 1.0, smoothstep(1.7, 3., y)); }
    d = smax(d, flank, .5);
  }

  // Wall cloud, lowered under the rain-free base, with a tail cloud pointing at the rain
  vec2 wc = p.xz - vec2(.6, -2.6);
  float wr = 2.05 * smoothstep(-.1, 1.25, y) + .1;
  float wall = min(wr - length(wc), min((y - .42) * 1.4, BASE + .5 - y));
  float tail = min(.24 - length(vec2((y - .98) * 1.1, wc.y - .1)), min(wc.x - 1., 4.6 - wc.x) * .3);
  wall = max(wall, tail);
  if(wall > d){ amp = .3; }
  return max(d, wall);
}

vec2 spin(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c*p.x + s*p.y, -s*p.x + c*p.y); }

// Cloud texture. Inside the updraft it turns with the mesocyclone, counterclockwise seen
// from above, so the near side moves left to right while it rises. Outside, it just drifts.
vec3 turning(vec3 p){ return vec3(spin(p.xz, uTime * .055), p.y - uTime * .016).xzy; }
float turnW(vec3 p){ return 1. - smoothstep(5.2, 8.2, length(p.xz)); }
float soft(vec3 p){
  float w = turnW(p); vec3 k = vec3(.062, .075, .062);
  float n = 0.;
  if(w > .01) n += w * texture(uN, turning(p) * k).g;
  if(w < .99) n += (1. - w) * texture(uN, (p - vec3(uTime * .02, 0., 0.)) * k).g;
  return n;
}
float lumps(vec3 q){
  return texture(uN, q * vec3(.062, .075, .062)).g * .6 + texture(uN, q * .17 + .37).b * .28 + texture(uN, q * .47 + .11).b * .12;
}
float detail(vec3 p, float amp){
  float w = turnW(p), n = 0.;
  if(w > .01) n += w * lumps(turning(p));
  if(w < .99) n += (1. - w) * lumps(p - vec3(uTime * .02, 0., 0.));
  return (n - .47) * 2.5 * amp;
}

float rainAt(vec3 p){
  vec2 c = (p.xz - vec2(11.2 + p.y * .35, 2.8)) / vec2(8.4, 6.4);
  float m = 1. - dot(c, c);
  if(m <= 0.) return 0.;
  float streak = texture(uN, vec3(p.x * .13 + p.y * .012, p.y * .012 + uTime * .012, p.z * .13)).a;
  return smoothstep(0., .85, m) * smoothstep(.22, .8, streak + m * .4) * (1. - smoothstep(3., 8.5, p.y)) * 1.35;
}

float hg(float c, float g){ float g2 = g*g; return (1. - g2) / pow(1. + g2 - 2.*g*c, 1.5) * .0796; }

void main(){
  vec2 px = floor(gl_FragCoord.xy) * 4. + uSub + .5;
  vec2 t = mix(uWin.xy, uWin.zw, px / uRes);
  o = vec4(0., 0., 0., 1.);
  if(t.y < -.004) return;
  vec3 rd = normalize(vec3(t.x, max(t.y, .0004), 1.));
  vec3 ro = -uStorm;
  // Clip to the box that holds the storm
  vec3 inv = 1. / rd;
  vec3 a = (vec3(-19., .0, -14.) - ro) * inv, b = (vec3(47., 16.2, 33.) - ro) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  float t0 = max(max(max(lo.x, lo.y), lo.z), 0.), t1 = min(min(hi.x, hi.y), hi.z);
  if(t1 <= t0) return;

  float jit = fract(52.9829189 * fract(dot(px, vec2(.06711056, .00583715))) + uFrame * .61803);
  float s = t0 + jit * .35;
  float T = 1.; vec3 col = vec3(0.);
  float cosA = dot(rd, uSun);
  float ph = hg(cosA, .62) * .55 + hg(cosA, -.15) * .45;
  float wsum = 0., dsum = 0.;

  for(int i = 0; i < uSteps; i++){
    if(s > t1 || T < .015) break;
    vec3 p = ro + rd * s;
    float amp; float d = form(p, amp);
    float rain = p.y < 8. ? rainAt(p) : 0.;
    float dt = .2 + s * .0022;
    if(d < -amp * 1.35){
      dt = clamp((-d - amp) * .72, .2, 3.);
      if(rain > .001 || (p.x > 2. && p.x < 22. && p.y < 8.5 && abs(p.z - 2.8) < 7.)) dt = min(dt, .8);
    } else {
      float n = d + detail(p, amp);
      float dens = smoothstep(0., .38, n);
      if(dens > .004){
        float tau = 0.; float ls = .22; vec3 lp = p;
        for(int j = 0; j < 5; j++){
          lp += uSun * ls; float la; float ld = form(lp, la);
          float ln = ld + (soft(lp) - .47) * 1.9 * la;
          tau += smoothstep(-.1, .7, ln) * ls; ls *= 1.85;
        }
        float direct = exp(-tau * 1.7) * .8 + exp(-tau * .34) * .2;
        float powder = 1. - .55 * exp(-max(n, 0.) * 3.2);
        float lit = smoothstep(uShade - 1.4, uShade + 1.8, p.y);
        vec3 sun = mix(uSunLo, uSunHi, smoothstep(1., 11., p.y)) * lit;
        float open = exp(-max(n, 0.) * .85);
        float up = smoothstep(1., 12., p.y);
        vec3 amb = uAmb * mix(.24, 1., up) * mix(.45, 1., open);
        // horizon glow sneaks in under the base from the sunset side
        amb += uGlow * smoothstep(3.4, .5, p.y) * smoothstep(5., -11., p.x) * open * 1.5;
        vec3 fl = p - uFlash.xyz;
        vec3 flash = vec3(.80, .86, 1.) * uFlash.w * (exp(-dot(fl, fl) * .16) + .10 * exp(-dot(fl, fl) * .02));
        vec3 c = sun * direct * powder * ph * 9. + amb + flash;
        float ex = dens * 3.6;
        float st = exp(-ex * dt);
        float w = T * (1. - st);
        // aerial perspective
        c = mix(uHaze, c, exp(-s * .0075));
        col += c * w; T *= st; wsum += w; dsum += w * s;
      }
      dt = mix(.32, .16, dens) + s * .0022;
    }
    if(rain > .001){
      float st = exp(-rain * .42 * dt);
      vec3 rc = mix(uRain, uHaze, .10 + .25 * smoothstep(1., 0., p.y));
      vec3 fl = p - uFlash.xyz;
      rc += vec3(.7, .78, 1.) * uFlash.w * .10 * exp(-dot(fl, fl) * .02);
      col += rc * T * (1. - st); T *= st;
    }
    s += dt;
  }
  o = vec4(col, T);
}`;

// Merges this frame's traced pixels with the reprojected history.
export const RESOLVE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uNew, uOld; uniform vec2 uRes, uSub, uSmall;
uniform vec4 uWin, uWinOld; uniform vec3 uStorm, uStormOld; uniform float uKeep, uMove;
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy); ivec2 cell = px / 4; ivec2 sub = px - cell * 4;
  vec2 t = mix(uWin.xy, uWin.zw, uv);
  vec2 cNew = uStorm.xy / uStorm.z, cOld = uStormOld.xy / uStormOld.z;
  vec2 tOld = (t - vec2(cNew.x, 0.)) * (uStorm.z / uStormOld.z) + vec2(cOld.x, 0.);
  vec2 h = (tOld - uWinOld.xy) / (uWinOld.zw - uWinOld.xy);
  bool ok = all(greaterThan(h, vec2(0.))) && all(lessThan(h, vec2(1.))) && uKeep > 0.;
  vec4 old = texture(uOld, h);
  if(sub == ivec2(uSub)){
    vec4 f = texelFetch(uNew, min(cell, ivec2(uSmall) - 1), 0);
    o = ok ? mix(f, old, uKeep) : f;
  } else {
    // While the view is sliding, lean on this frame's coarse trace so old samples don't show as dots.
    vec4 soft = texture(uNew, (gl_FragCoord.xy + 1.5 - uSub) / uRes);
    o = ok ? mix(old, soft, uMove) : soft;
  }
}`;

// Sky, storm, ground and road. Runs at screen resolution.
export const VIEW = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D uStormTex; uniform sampler3D uN;
uniform vec4 uWin; uniform vec2 uPix;       // pixel size in tan space
uniform vec3 uZen, uMid, uHor, uFar, uGround, uRoadC;
uniform vec3 uSun; uniform float uTime, uTravel, uSpeed, uStars, uFlashSky, uExposure, uCamH, uCamX, uCloudy;
float sat(float x){ return clamp(x, 0., 1.); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
vec3 sky(vec2 t){
  float e = max(t.y, 0.) / sqrt(1. + t.x*t.x);
  float az = atan(t.x);
  float side = smoothstep(1.15, -.75, az);              // 1 on the sunset side
  vec3 hor = mix(uFar, uHor, side * side);
  vec3 c = mix(hor, uMid, smoothstep(0., .15 + .035 * side, e));
  c = mix(c, uZen, smoothstep(.1, .72, e));
  c += uHor * vec3(.42, .26, .12) * exp(-e * 19.) * side * side;
  return c;
}
vec3 aces(vec3 x){ x *= uExposure; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
float line(float x, float c, float w, float aa){ return sat((w * .5 - abs(x - c)) / aa + .5); }
void main(){
  vec2 t = mix(uWin.xy, uWin.zw, uv);
  vec3 col;
  float tree = .0035 + .0075 * texture(uN, vec3(t.x * .9 + uTravel * .00002, .2, .7)).a
             + .0045 * texture(uN, vec3(t.x * 5.2 + uTravel * .0001, .6, .1)).b;
  if(t.y > 0.){
    col = sky(t);
    if(uStars > 0.){
      vec2 g = t * 95.; vec2 id = floor(g); float h = hash(id);
      vec2 f = fract(g) - .5 - (vec2(hash(id + 7.), hash(id + 13.)) - .5) * .7;
      float st = step(.955, h) * exp(-dot(f, f) * 220.) * (.35 + .65 * hash(id + 3.));
      col += vec3(.85, .9, 1.) * st * uStars * smoothstep(.16, .55, t.y);
    }
    // thin high cloud, also used to tint the sky when Milwaukee is overcast
    float ci = texture(uN, vec3(t.x * .22 / (t.y + .22) + uTime * .0004, .1 / (t.y + .16), .5)).a;
    col = mix(col, mix(uMid, uHor, .35 * smoothstep(.5, .0, t.y)), smoothstep(.48, .8, ci) * (.16 + .5 * uCloudy) * smoothstep(.02, .2, t.y));
    vec4 s = texture(uStormTex, uv);
    col = col * s.a + s.rgb;
    col += vec3(.6, .7, 1.) * uFlashSky * .03;
    // far tree line
    float m = smoothstep(uPix.y, -uPix.y, t.y - tree);
    vec3 dark = mix(uGround * .22, sky(vec2(t.x, .01)), .10);
    col = mix(col, dark, m);
  } else {
    float z = uCamH / max(-t.y, 1e-4);              // metres ahead
    float x = t.x * z + uCamX;
    float az = z / max(-t.y, 1e-4) * uPix.y;         // footprint of a pixel along the road
    float ax = max(z * uPix.x, .012);
    float w = z + uTravel;
    vec3 glow = sky(vec2(t.x, .012 + .02));
    float fog = 1. - exp(-z * .00115);
    // fields: crop rows running with the road, broken into parcels
    float par = floor(w / 420.) + floor((x + 2000.) / 260.) * 7.;
    float tone = .7 + .6 * hash(vec2(par, 3.));
    float rows = mix(.5 + .5 * sin(x * 2.05), .5, smoothstep(.10, .55, max(ax, az * .02)));
    float gr = texture(uN, vec3(x * .021, w * .009, .3)).a;
    vec3 g = uGround * tone * (.6 + .42 * mix(.5, rows, smoothstep(15., 19., abs(x + 10.))) + .75 * gr);
    g += glow * .03 * rows;
    float blade = texture(uN, vec3(x * .55, w * .21, .15)).b * .6 + texture(uN, vec3(x * 1.7, w * .6, .6)).b * .4;
    g *= mix(1., .45 + 1.35 * blade, smoothstep(.09, .012, ax));
    col = g;
    // two carriageways: ours is centred near x = 0, the other one sits across the median
    for(int k = 0; k < 2; k++){
      float c = k == 0 ? 0. : -21.;
      float rx = x - c;
      float ed = sat((5.9 - abs(rx + (k == 0 ? -.6 : .6))) / max(ax, .15) + .5);
      if(ed > 0.){
        float gn = texture(uN, vec3(rx * .31, w * .017, .8)).a;
        float wear = .92 + .16 * smoothstep(.55, 0., abs(abs(rx) - 1.85) - .55);
        vec3 r = uRoadC * (.72 + .55 * gn) * wear;
        // low sun skims off the pavement at grazing angles
        float fres = pow(1. - sat(-t.y / .34), 5.);
        r = mix(r, glow * .62, fres * .62);
        r += uRoadC * 2.2 * exp(-z * .045) * smoothstep(5.5, 0., abs(rx - .3) - z * .06) * (k == 0 ? 1. : 0.);   // headlights
        float blur = max(az, uSpeed * .5);
        float ds = abs(fract(w / 12.2) - .5) * 12.2;              // 10 ft dash, 30 ft gap
        float dash = sat((1.52 - ds) / max(blur, .05) + .5);
        dash = mix(dash, .25, sat(blur / 6.));
        float yel = line(rx, k == 0 ? -3.75 : 3.75, .15, ax) * sat(.15 / ax + .25);
        float wht = line(rx, k == 0 ? 3.75 : -3.75, .15, ax) * sat(.15 / ax + .25) + line(rx, 0., .15, ax) * dash * sat(.15 / ax + .25);
        float night = .34 + 1.0 * exp(-z * .02);
        r = mix(r, vec3(.95, .60, .06) * night, sat(yel));
        r = mix(r, vec3(.82, .82, .78) * night, sat(wht));
        col = mix(col, r, ed);
      }
    }
    vec3 hz = mix(uGround * .3, sky(vec2(t.x, .006)), .22);
    col = mix(col, hz, fog * .9);
    col += vec3(.6, .7, 1.) * uFlashSky * .012;
    col = mix(col, mix(uGround * .22, sky(vec2(t.x, .01)), .10), smoothstep(-.004, .0, t.y));
  }
  col = pow(aces(col), vec3(1. / 2.2));
  col += (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .012;    // dither, hides banding
  o = vec4(col, 1.);
}`;

// Roadside objects: flat quads with a colour, or a slice of the sign atlas.
export const OBJ_V = `#version 300 es
in vec3 p; in vec4 c; in vec3 q;
uniform vec4 uWin; uniform vec2 uCam;
out vec4 vc; out vec3 vq; out float vz;
void main(){ vc = c; vq = q; vz = p.z;
  vec2 t = vec2(p.x - uCam.x, p.y - uCam.y);   // still multiplied by z, so depth divides for free
  vec2 s = (t - uWin.xy * p.z) / (uWin.zw - uWin.xy) * 2. - p.z;
  gl_Position = vec4(s, 0., p.z); }`;

export const OBJ_F = `#version 300 es
precision highp float;
in vec4 vc; in vec3 vq; in float vz; out vec4 o;
uniform sampler2D uAtlas; uniform vec3 uFog; uniform float uFlashSky;
void main(){
  vec4 c = vc;
  if(vq.z > 2.5){                                       // tree crown: a ragged blob
    float a = atan(vq.y, vq.x), k = vc.r * 60.;
    float r = .74 + .10 * sin(a * 4. + k) + .07 * sin(a * 9. - k * 2.) + .05 * sin(a * 17. + k * 3.);
    float d = length(vq.xy); c = vec4(.05, .056, .06, smoothstep(r, r - max(fwidth(d) * 1.5, .06), d)); }
  else if(vq.z > 1.5){ float d = length(vq.xy); o = vec4(c.rgb * c.a * exp(-d*d*5.), 0.); return; }  // light glow
  else if(vq.z > .5){ vec4 t = texture(uAtlas, vq.xy); c = vec4(t.rgb * vc.rgb, t.a * vc.a); }
  float f = 1. - exp(-vz * .0016);
  c.rgb = mix(c.rgb, uFog, f);
  c.rgb += vec3(.5,.6,.8) * uFlashSky * .02;
  o = vec4(c.rgb * c.a, c.a);
}`;
