const fs=require('node:fs')
const p=require('./package-lock.json').packages
const api=new Set, cli=new Set
function trace(dir,set){
 if(set.has(dir)||!fs.existsSync(dir))return
 set.add(dir)
 const meta=p[dir]
 if(!meta)throw Error(dir)
 for(const key of Object.keys({...meta.dependencies,...meta.optionalDependencies,...meta.peerDependencies})){
  if(['typescript','prisma','@prisma/client'].includes(key))continue
  let v=dir
  for(;;){
   const dest=(v?v+'/':'')+'node_modules/'+key
   if(p[dest]&&fs.existsSync(dest)){trace(dest,set);break}
   if(!v)break
   v=v.slice(0,Math.max(0,v.lastIndexOf('/node_modules/')))
  }
 }
}
for(const pkg of Object.keys(p[''].dependencies))trace('node_modules/'+pkg,pkg==='prisma'?cli:api)
api.add('node_modules/.prisma/client')
function keep(path,root){
 if(path===root)return true
 const rel=path.slice(root.length+1)
 if(rel==='node_modules'||rel.endsWith('.map')||rel.endsWith('.d.ts')||rel.endsWith('.d.mts'))return false
 if(root.includes('linuxmusl-x64'))return false
 if(root==='node_modules/@prisma/client'&&/^runtime\/query_(compiler|engine)_bg\./.test(rel))return false
 if(root==='node_modules/prisma'&&/^(prisma-client|build\/public|libquery_engine-|build\/query_(compiler|engine)_bg\.)/.test(rel))return false
 if(root==='node_modules/@prisma/engines'&&rel.startsWith('libquery_engine-'))return false
 return true
}
for(const [set,out] of [[api,'api'],[cli,'tools']]){
 for(const root of set){
  if((out==='tools'&&api.has(root))||root.includes('linuxmusl-x64'))continue
  fs.cpSync(root,out+'/'+root,{recursive:true,preserveTimestamps:true,filter:path=>keep(path,root)})
 }
}
console.log('reachable',api.size,cli.size)