export interface TextureRenderer {
  uv: Float32Array;
  pixels: ImageData;
  render?(points: Float32Array, zoom: number): boolean;
  dispose?(): void;
}

/** A single texture and a fixed shader for the static 3D preview.
 * Rendering offscreen keeps the same visible canvas through WebGL context
 * loss. The software renderer can reuse the decoded pixels immediately. */
export async function textureRenderer(ctx: CanvasRenderingContext2D, indices: Uint32Array,
  source: {png: Uint8Array<ArrayBuffer>; uv: Float32Array}, interactive = true): Promise<TextureRenderer> {
  const {png,uv} = source;
  const doc = ctx.canvas.ownerDocument;
  const image = await createImageBitmap(new Blob([png],{type:'image/png'}));
  const decoded = doc.createElement('canvas');
  let pixels: ImageData;
  try {
    decoded.width = image.width;
    decoded.height = image.height;
    const paint = decoded.getContext('2d')!;
    paint.drawImage(image,0,0);
    pixels = paint.getImageData(0,0,image.width,image.height);
  } finally { image.close(); }
  const software = {uv,pixels};
  // A static thumbnail needs only a single CPU frame and no WebGL context.
  if (!interactive) return software;
  const frame = doc.createElement('canvas');
  frame.width = frame.height = ctx.canvas.width;
  const gl = frame.getContext('webgl2',{alpha:true,antialias:true});
  if (!gl) return software;
  const dispose = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  try {
    const program = gl.createProgram()!;
    const shader = (type:number,source:string) => {
      const part = gl.createShader(type)!;
      gl.shaderSource(part,source);
      gl.compileShader(part);
      gl.attachShader(program,part);
      gl.deleteShader(part);
    };
    shader(gl.VERTEX_SHADER,`#version 300 es
      layout(location=0) in vec3 position;
      layout(location=1) in vec2 uv;
      uniform float scale;
      out vec2 tex;
      out vec3 point;
      void main() {
        point = position;
        tex = uv;
        gl_Position = vec4(position.x * scale, -position.y * scale, -position.z * 0.5, 1.);
      }`);
    shader(gl.FRAGMENT_SHADER,`#version 300 es
      precision highp float;
      uniform sampler2D asset;
      in vec2 tex;
      in vec3 point;
      out vec4 color;
      void main() {
        vec3 normal = normalize(cross(dFdx(point), dFdy(point)));
        color = vec4(texture(asset, tex).rgb * (0.62 + 0.38 * abs(normal.z)), 1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('Shader unavailable');
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,uv,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1,2,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
    const scale = gl.getUniformLocation(program,'scale');
    function render(points:Float32Array,zoom:number) {
      if (!gl || gl.isContextLost()) return false;
      gl.bufferData(gl.ARRAY_BUFFER,points,gl.DYNAMIC_DRAW);
      gl.uniform1f(scale,zoom);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_INT,0);
      if (gl.getError() !== gl.NO_ERROR) return false;
      ctx.clearRect(0,0,frame.width,frame.height);
      ctx.drawImage(frame,0,0);
      return true;
    }
    return {...software,render,dispose};
  } catch {
    dispose();
    return software;
  }
}
