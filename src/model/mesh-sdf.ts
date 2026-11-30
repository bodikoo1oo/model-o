/**
 * Signed distance to a closed-ish triangle mesh (positive outside, along
 * the interpolated vertex normals at the closest point). Used at attach
 * time to fit official BodyParts3D limb segments into the MakeHuman
 * skin; pure geometry, no tissue values.
 */
export type MeshSdfHit = { d: number; nx: number; ny: number; nz: number; qx: number; qy: number; qz: number };

export function makeMeshSdf(
  pos: Float32Array,
  idx: ArrayLike<number>,
  nrm: Float32Array,
  cell = 0.01,
  keepTri?: (t: number) => boolean,
): (px: number, py: number, pz: number, maxRing?: number) => MeshSdfHit {
  const map = new Map<number, number[]>();
  const K = (a: number, b: number, c: number) => ((a + 1024) * 2048 + (b + 1024)) * 2048 + (c + 1024);
  const nt = idx.length / 3;
  for (let t = 0; t < nt; t++) {
    if (keepTri && !keepTri(t)) continue;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < 3; k++) { const v = idx[t*3+k]!*3; x0=Math.min(x0,pos[v]!);x1=Math.max(x1,pos[v]!);y0=Math.min(y0,pos[v+1]!);y1=Math.max(y1,pos[v+1]!);z0=Math.min(z0,pos[v+2]!);z1=Math.max(z1,pos[v+2]!); }
    for (let a = Math.floor(x0/cell); a <= Math.floor(x1/cell); a++) for (let b = Math.floor(y0/cell); b <= Math.floor(y1/cell); b++) for (let c = Math.floor(z0/cell); c <= Math.floor(z1/cell); c++) {
      const k = K(a, b, c); let l = map.get(k); if (!l) map.set(k, l = []); l.push(t);
    }
  }
  const stamp = new Int32Array(nt);
  let stampId = 0;
  function closest(px: number, py: number, pz: number, t: number) {
    const ia = idx[t*3]!*3, ib = idx[t*3+1]!*3, ic = idx[t*3+2]!*3;
    const ax=pos[ia]!,ay=pos[ia+1]!,az=pos[ia+2]!,bx=pos[ib]!,by=pos[ib+1]!,bz=pos[ib+2]!,cx=pos[ic]!,cy=pos[ic+1]!,cz=pos[ic+2]!;
    // Ericson closest point on triangle
    const abx=bx-ax,aby=by-ay,abz=bz-az,acx=cx-ax,acy=cy-ay,acz=cz-az,apx=px-ax,apy=py-ay,apz=pz-az;
    const d1=abx*apx+aby*apy+abz*apz,d2=acx*apx+acy*apy+acz*apz;
    let u=1,v=0,w=0;
    if(d1<=0&&d2<=0){u=1;v=0;w=0;} else {
      const bpx=px-bx,bpy=py-by,bpz=pz-bz;const d3=abx*bpx+aby*bpy+abz*bpz,d4=acx*bpx+acy*bpy+acz*bpz;
      if(d3>=0&&d4<=d3){u=0;v=1;w=0;} else {
        const vc=d1*d4-d3*d2;
        if(vc<=0&&d1>=0&&d3<=0){const s=d1/(d1-d3);u=1-s;v=s;w=0;} else {
          const cpx=px-cx,cpy=py-cy,cpz=pz-cz;const d5=abx*cpx+aby*cpy+abz*cpz,d6=acx*cpx+acy*cpy+acz*cpz;
          if(d6>=0&&d5<=d6){u=0;v=0;w=1;} else {
            const vb=d5*d2-d1*d6;
            if(vb<=0&&d2>=0&&d6<=0){const s=d2/(d2-d6);u=1-s;v=0;w=s;} else {
              const va=d3*d6-d5*d4;
              if(va<=0&&(d4-d3)>=0&&(d5-d6)>=0){const s=(d4-d3)/((d4-d3)+(d5-d6));u=0;v=1-s;w=s;} else {
                const den=1/(va+vb+vc);v=vb*den;w=vc*den;u=1-v-w;}}}}}}
    const qx=u*ax+v*bx+w*cx,qy=u*ay+v*by+w*cy,qz=u*az+v*bz+w*cz;
    const nx=u*nrm[ia]!+v*nrm[ib]!+w*nrm[ic]!,ny=u*nrm[ia+1]!+v*nrm[ib+1]!+w*nrm[ic+1]!,nz=u*nrm[ia+2]!+v*nrm[ib+2]!+w*nrm[ic+2]!;
    return { d2:(px-qx)**2+(py-qy)**2+(pz-qz)**2, s: (px-qx)*nx+(py-qy)*ny+(pz-qz)*nz, qx,qy,qz,nx,ny,nz };
  }
  return function sdf(px: number, py: number, pz: number, maxRing = 6) {
    const a = Math.floor(px/cell), b = Math.floor(py/cell), c = Math.floor(pz/cell);
    let best: ReturnType<typeof closest> | null = null;
    stampId++;
    if (stampId > 2e9) { stamp.fill(0); stampId = 1; }
    for (let r = 0; r <= maxRing; r++) {
      for (let i=-r;i<=r;i++) for (let j=-r;j<=r;j++) for (let k=-r;k<=r;k++) {
        if (Math.max(Math.abs(i),Math.abs(j),Math.abs(k)) !== r) continue;
        const l = map.get(K(a+i, b+j, c+k)); if (!l) continue;
        for (const t of l) { if (stamp[t] === stampId) continue; stamp[t] = stampId; const q = closest(px,py,pz,t); if (!best || q.d2 < best.d2) best = q; }
      }
      if (best && Math.sqrt(best.d2) < r * cell) break;
    }
    if (!best) return { d: Infinity, nx:0,ny:0,nz:0,qx:0,qy:0,qz:0 };
    const dd = Math.sqrt(best.d2);
    return { d: best.s >= 0 ? dd : -dd, nx: best.nx, ny: best.ny, nz: best.nz, qx: best.qx, qy: best.qy, qz: best.qz };
  };
}
