// MLS-MPM de agua (Hu et al. 2018, "A Moving Least Squares Material Point Method"), para WASM com SIMD.
// Cada particula e um voxel de agua. A grade tem um no a cada 2 voxels, em blocos esparsos de 4x4x4
// nos: um bloco cobre um brick de fluido. Gerar o modulo: node scripts/build-mpm.mjs
// Unidades: posicao em nos (2 voxels), velocidade em nos por segundo, massa 1 = um voxel cheio.
#include <wasm_simd128.h>
#include <stdint.h>
typedef v128_t V;
#define EXPORT(n) __attribute__((export_name(#n)))
#define F(x) wasm_f32x4_splat(x)
#define ADD wasm_f32x4_add
#define MUL wasm_f32x4_mul
#define SUB wasm_f32x4_sub

typedef struct { float x,y,z,m; float vx,vy,vz,r; float c0[3]; int32_t units; float c1[3]; int32_t calm; float c2[3]; int32_t tag; } P;
#define MAXP 120000
#define MAXB 6144
#define MX 64
#define MY 64
#define MZ 64

static P pa[MAXP], pb[MAXP];
static P *ps=pa;
static int32_t n;
static int32_t map[MX*MY*MZ];
static int32_t bx[MAXB],by[MAXB],bz[MAXB];
static V grid[MAXB][64];
static uint8_t cell[MAXB][512];     // 0 = passa
static float wall[MAXB][64];        // voxels tomados na celula do no
static V face[MAXB][64];            // para fora da parede; zero longe dela
static uint8_t wet[MAXB];           // alguma parede no bloco
static int32_t hood[MAXB][8];       // vizinhos para +x +y +z
static int32_t nb;
static uint8_t touched[MAXB];
// Densidade: quanto vale a medida na grade contra a que a particula carrega. E o amortecimento do som.
#define RELAX .1f
static float VISC=0;
static int32_t bin[MAXP], ord[MAXP], start[MAXB+1];

EXPORT(particles) P* particles(void){return ps;}
EXPORT(cells) uint8_t* cells(void){return cell[0];}
EXPORT(blocks) int32_t blocks(void){return nb;}
EXPORT(capacity) int32_t capacity(void){return MAXP;}
static inline int slot(int x,int y,int z){return (x&(MX-1))|((y&(MY-1))<<6)|((z&(MZ-1))<<12);}
static inline int find(int x,int y,int z){int b=map[slot(x,y,z)]-1; return b>=0&&bx[b]==x&&by[b]==y&&bz[b]==z?b:-1;}
EXPORT(find) int32_t find_(int x,int y,int z){return find(x,y,z);}
EXPORT(reset) void reset(void){for(int b=0;b<nb;b++)map[slot(bx[b],by[b],bz[b])]=0;nb=0;}
// Um bloco novo nasce fechado: o que nao foi carregado e parede. -1 se nao cabe.
EXPORT(block) int32_t block(int x,int y,int z){
  int s=slot(x,y,z),b=map[s]-1;
  if(b>=0)return bx[b]==x&&by[b]==y&&bz[b]==z?b:-1;
  if(nb>=MAXB)return -1;
  b=nb++;map[s]=b+1;bx[b]=x;by[b]=y;bz[b]=z;
  __builtin_memset(cell[b],1,512);
  return b;
}
// Depois de carregar os blocos: paredes por no e vizinhos.
EXPORT(prepare) void prepare(void){
  for(int b=0;b<nb;b++){int any=0;for(int k=0;k<4;k++)for(int j=0;j<4;j++)for(int i=0;i<4;i++){
    int c=0;const uint8_t*q=cell[b]+(((j*2)<<6)|((k*2)<<3)|(i*2));
    for(int d=0;d<8;d++)c+=q[(d&1)|((d>>1&1)<<6)|((d>>2)<<3)]!=0;
    wall[b][i|j<<2|k<<4]=c;any|=c;}
    wet[b]=any!=0;
    for(int d=0;d<8;d++)hood[b][d]=find(bx[b]+(d&1),by[b]+(d>>1&1),bz[b]+(d>>2));}
  // A normal sai de quanto ha de parede em volta: num barranco de degraus ela e a da ladeira, e a agua escorre.
  static int8_t ext[216]; // o bloco e uma volta dos vizinhos
  for(int b=0;b<nb;b++){if(!wet[b])continue;
   int near[27];for(int d=0;d<27;d++)near[d]=d==13?b:find(bx[b]+d%3-1,by[b]+d/3%3-1,bz[b]+d/9-1);
   for(int k=0;k<6;k++)for(int j=0;j<6;j++)for(int i=0;i<6;i++){int x=i-1,y=j-1,z=k-1,o=near[((x>>2)+1)+3*((y>>2)+1)+9*((z>>2)+1)];
     ext[i+6*(j+6*k)]=o<0?8:(int8_t)wall[o][(x&3)|(y&3)<<2|(z&3)<<4];}
   #define taken(b,x,y,z) ext[(x)+1+6*((y)+1+6*((z)+1))]
   for(int k=0;k<4;k++)for(int j=0;j<4;j++)for(int i=0;i<4;i++){
    int at=i|j<<2|k<<4;V v=F(0);
    if(wall[b][at]>=3){
      int x=taken(b,i-1,j,k)-taken(b,i+1,j,k),y=taken(b,i,j-1,k)-taken(b,i,j+1,k),z=taken(b,i,j,k-1)-taken(b,i,j,k+1);
      if(!(x|y|z)&&wall[b][at]>7)for(int d=0;d<27;d++){int o[3]={d%3-1,d/3%3-1,d/9-1},c=8-taken(b,i+o[0],j+o[1],k+o[2]);x+=o[0]*c;y+=o[1]*c;z+=o[2]*c;}
      if(x|y|z)v=MUL(wasm_f32x4_make(x,y,z,0),F(1/__builtin_sqrtf(x*x+y*y+z*z)));}
    face[b][at]=v;}}
}
static inline int ifl(float x){return (int)__builtin_floorf(x);}
// No k fica no centro da celula k: posicao k+0.5. Base do nucleo = floor(x-1).
static inline int home(const P*p){return find(ifl(p->x-1)>>2,ifl(p->y-1)>>2,ifl(p->z-1)>>2);}
static int sort(void){ // indices por bloco
  for(int b=0;b<=nb;b++)start[b]=0;
  for(int i=0;i<n;i++){int b=home(ps+i);bin[i]=b;start[(b<0?0:b)+1]++;}
  for(int b=0;b<nb;b++)start[b+1]+=start[b];
  static int32_t at[MAXB];for(int b=0;b<nb;b++)at[b]=start[b];
  for(int i=0;i<n;i++)ord[at[bin[i]<0?0:bin[i]]++]=i;
  return 0;
}
EXPORT(reorder) void reorder(int count){n=count;sort();P*o=ps==pa?pb:pa;for(int i=0;i<n;i++)o[i]=ps[ord[i]];ps=o;}
static V scratch[216];
#define LOOP8 for(int d=0;d<8;d++){int h=hood[b][d];if(h<0)continue;int x1=d&1?2:4,y1=d>>1&1?2:4,z1=d>>2?2:4,ox=d&1?4:0,oy=(d>>1&1)?4:0,oz=d>>2?4:0; \
  for(int k=0;k<z1;k++)for(int j=0;j<y1;j++)for(int i=0;i<x1;i++){V*g=&grid[h][i|j<<2|k<<4];V*s=&scratch[(i+ox)+6*((j+oy)+6*(k+oz))];
static inline V weights(float f){return wasm_f32x4_make(.5f*(1.5f-f)*(1.5f-f),.75f-(f-1)*(f-1),.5f*(f-.5f)*(f-.5f),0);}

EXPORT(run) void run(int count,int subs,float dt,float gravity,float c2,float drag,float slow,float rough,float still,float vmax){
  n=count;VISC=.3f*__builtin_sqrtf(c2);
  float calm=1/(slow*slow);
  V G=wasm_f32x4_make(0,-gravity*dt,0,0);
  for(int s=0;s<subs;s++){
    sort();
    // So os blocos em que alguma particula encosta.
    __builtin_memset(touched,0,nb);
    for(int b=0;b<nb;b++)if(start[b]!=start[b+1])for(int d=0;d<8;d++){int h=hood[b][d];if(h>=0&&!touched[h]){touched[h]=1;__builtin_memset(grid[h],0,sizeof(V)*64);}}
    // --- particulas -> grade
    for(int b=0;b<nb;b++){int a=start[b],e=start[b+1];if(a==e)continue;
      __builtin_memset(scratch,0,sizeof scratch);
      float ox=bx[b]*4,oy=by[b]*4,oz=bz[b]*4;
      for(int q=a;q<e;q++){const P*p=ps+ord[q];if(bin[ord[q]]<0)continue;
        float x=p->x-.5f-ox,y=p->y-.5f-oy,z=p->z-.5f-oz;int ix=(int)(x-.5f),iy=(int)(y-.5f),iz=(int)(z-.5f);
        float fx=x-ix,fy=y-iy,fz=z-iz; // 0.5 .. 1.5
        V wx=weights(fx),wy=weights(fy),wz=weights(fz);
        // A agua conta como cheia um pouco antes de 8 por celula: na borda dela a grade mede menos.
        float r=p->r*.1328f,press=0;
        if(r>1)press=c2*(r*r-1/r)*(1/3.f);
        if(r>.9f){press-=VISC*(p->c0[0]+p->c1[1]+p->c2[2]);if(press<0)press=0;}
        float m=p->m,pp=dt*4*press*m;
        V Q0=ADD(MUL(wasm_f32x4_make(p->c0[0],p->c1[0],p->c2[0],0),F(m)),wasm_f32x4_make(pp,0,0,0));
        V Q1=ADD(MUL(wasm_f32x4_make(p->c0[1],p->c1[1],p->c2[1],0),F(m)),wasm_f32x4_make(0,pp,0,0));
        V Q2=ADD(MUL(wasm_f32x4_make(p->c0[2],p->c1[2],p->c2[2],0),F(m)),wasm_f32x4_make(0,0,pp,0));
        V A=wasm_f32x4_make(p->vx*m,p->vy*m,p->vz*m,m);
        A=SUB(A,ADD(ADD(MUL(Q0,F(fx)),MUL(Q1,F(fy))),MUL(Q2,F(fz))));
        V wx0=wasm_i32x4_shuffle(wx,wx,0,0,0,0),wx1=wasm_i32x4_shuffle(wx,wx,1,1,1,1),wx2=wasm_i32x4_shuffle(wx,wx,2,2,2,2);
        float WY[4],WZ[4];wasm_v128_store(WY,wy);wasm_v128_store(WZ,wz);
        V Q02=ADD(Q0,Q0);
        V*g=scratch+ix+6*(iy+6*iz);
        for(int k=0;k<3;k++){V B=A;for(int j=0;j<3;j++){V w=F(WY[j]*WZ[k]);V*h=g+6*(j+6*k);
            V wb=MUL(w,B),wq=MUL(w,Q0);
            h[0]=ADD(h[0],MUL(wx0,wb));wb=ADD(wb,wq);h[1]=ADD(h[1],MUL(wx1,wb));wb=ADD(wb,wq);h[2]=ADD(h[2],MUL(wx2,wb));
            B=ADD(B,Q1);}
          A=ADD(A,Q2);}
      }
      LOOP8 *g=ADD(*g,*s);}}
    }
    // --- grade: velocidade, gravidade, paredes. O quarto numero passa a ser a densidade, com a da parede.
    for(int b=0;b<nb;b++){if(!touched[b])continue;V*g=grid[b];const float*w=wall[b];int hard=wet[b];
      for(int i=0;i<64;i++){float m=wasm_f32x4_extract_lane(g[i],3);
        if(m<=1e-6f){g[i]=wasm_f32x4_make(0,0,0,hard?w[i]:0);continue;}
        V v=ADD(MUL(g[i],F(1/m)),G);
        {V q=MUL(v,v);float e=wasm_f32x4_extract_lane(q,0)+wasm_f32x4_extract_lane(q,1)+wasm_f32x4_extract_lane(q,2);
          // Marola perde forca sozinha; onda, jato e queda, nao.
          v=MUL(v,F(1-dt*still/(1+e*e*calm*calm*.05f)));}
        if(hard){V o=face[b][i];
          if(wasm_v128_any_true(o)){
            V q=MUL(v,o);float in=wasm_f32x4_extract_lane(q,0)+wasm_f32x4_extract_lane(q,1)+wasm_f32x4_extract_lane(q,2);
            if(in<0)v=SUB(v,MUL(o,F(in)));
            // Devagar, o chao segura a agua, que senao ferve parada; depressa, ela escorrega.
            q=MUL(v,v);float e=wasm_f32x4_extract_lane(q,0)+wasm_f32x4_extract_lane(q,1)+wasm_f32x4_extract_lane(q,2);
            v=MUL(v,F((1-(1-drag)/(1+e*calm))/(1+dt*rough*__builtin_sqrtf(e))));}
          m+=w[i];}
        g[i]=wasm_f32x4_replace_lane(v,3,m);}
    }
    // --- grade -> particulas
    V lo=F(-vmax),hi=F(vmax);
    for(int b=0;b<nb;b++){int a=start[b],e=start[b+1];if(a==e)continue;
      __builtin_memset(scratch,0,sizeof scratch);
      LOOP8 *s=*g;}}
      float ox=bx[b]*4,oy=by[b]*4,oz=bz[b]*4;
      for(int q=a;q<e;q++){P*p=ps+ord[q];if(bin[ord[q]]<0)continue;
        float x=p->x-.5f-ox,y=p->y-.5f-oy,z=p->z-.5f-oz;int ix=(int)(x-.5f),iy=(int)(y-.5f),iz=(int)(z-.5f);
        float fx=x-ix,fy=y-iy,fz=z-iz;
        V wx=weights(fx),wy=weights(fy),wz=weights(fz);
        V wx0=wasm_i32x4_shuffle(wx,wx,0,0,0,0),wx1=wasm_i32x4_shuffle(wx,wx,1,1,1,1),wx2=wasm_i32x4_shuffle(wx,wx,2,2,2,2);
        float WY[4],WZ[4];wasm_v128_store(WY,wy);wasm_v128_store(WZ,wz);
        const V*g=scratch+ix+6*(iy+6*iz);
        V S=F(0),SX=S,SY=S,SZ=S;
        for(int k=0;k<3;k++){V T=F(0),TY=T;for(int j=0;j<3;j++){const V*h=g+6*(j+6*k);V w=F(WY[j]*WZ[k]);
            V c=MUL(wx1,h[1]),d=MUL(wx2,h[2]);V sum=MUL(w,ADD(ADD(MUL(wx0,h[0]),c),d));V dx=MUL(w,ADD(c,ADD(d,d)));
            T=ADD(T,sum);SX=ADD(SX,dx);if(j==1)TY=ADD(TY,sum);else if(j==2)TY=ADD(TY,ADD(sum,sum));}
          S=ADD(S,T);SY=ADD(SY,TY);if(k==1)SZ=ADD(SZ,T);else if(k==2)SZ=ADD(SZ,ADD(T,T));}
        // colunas de C = 4 * soma w v (no - particula)
        V four=F(4);
        V C0=MUL(four,SUB(SX,MUL(S,F(fx)))),C1=MUL(four,SUB(SY,MUL(S,F(fy)))),C2=MUL(four,SUB(SZ,MUL(S,F(fz))));
        float cx[4],cy[4],cz[4],v[4];wasm_v128_store(cx,C0);wasm_v128_store(cy,C1);wasm_v128_store(cz,C2);
        float rho=wasm_f32x4_extract_lane(S,3);
        V vv=wasm_f32x4_min(hi,wasm_f32x4_max(lo,S));wasm_v128_store(v,vv);
        p->c0[0]=cx[0];p->c0[1]=cy[0];p->c0[2]=cz[0];p->c1[0]=cx[1];p->c1[1]=cy[1];p->c1[2]=cz[1];p->c2[0]=cx[2];p->c2[1]=cy[2];p->c2[2]=cz[2];
        float div=dt*(cx[0]+cy[1]+cz[2]);if(div>.3f)div=.3f;if(div<-.3f)div=-.3f;
        p->r=(RELAX*rho+(1-RELAX)*p->r)*(1-div);
        // anda, um eixo por vez, sem entrar em voxel tomado
        float X[3]={p->x,p->y,p->z};int o[3]={ifl(X[0]*2),ifl(X[1]*2),ifl(X[2]*2)};
        float N[3]={X[0]+v[0]*dt,X[1]+v[1]*dt,X[2]+v[2]*dt};int t[3]={ifl(N[0]*2),ifl(N[1]*2),ifl(N[2]*2)};
        if(t[0]!=o[0]||t[1]!=o[1]||t[2]!=o[2]){
          for(int d=0;d<3;d++){int ax=d==0?1:d==1?0:2;if(t[ax]==o[ax]){X[ax]=N[ax];continue;}
            int k[3]={o[0],o[1],o[2]};k[ax]=t[ax];int cb=find(k[0]>>3,k[1]>>3,k[2]>>3);
            if(cb<0||cell[cb][((k[1]&7)<<6)|((k[2]&7)<<3)|(k[0]&7)]){
              // Degrau de um voxel: passa por cima, com a velocidade que tem.
              int up=k[1]+1,ub=ax==1?-1:find(k[0]>>3,up>>3,k[2]>>3),hb=ax==1?-1:find(o[0]>>3,up>>3,o[2]>>3);
              if(ub>=0&&hb>=0&&!cell[ub][((up&7)<<6)|((k[2]&7)<<3)|(k[0]&7)]&&!cell[hb][((up&7)<<6)|((o[2]&7)<<3)|(o[0]&7)]){
                X[ax]=N[ax];o[ax]=t[ax];o[1]=up;X[1]=up*.5f+.004f;t[1]=up;N[1]=X[1];continue;}
              X[ax]=v[ax]>0?(o[ax]+1)*.5f-.004f:o[ax]*.5f+.004f;v[ax]=0;}
            else{X[ax]=N[ax];o[ax]=t[ax];}}
          p->x=X[0];p->y=X[1];p->z=X[2];
        }else{p->x=N[0];p->y=N[1];p->z=N[2];}
        p->vx=v[0];p->vy=v[1];p->vz=v[2];
      }
    }
  }
}
