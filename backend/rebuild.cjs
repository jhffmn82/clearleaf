'use strict';
const {Store}=require('./store.cjs');
const file=process.env.CLEARLEAF_DB||require('node:path').join(__dirname,'../data/store.sqlite');
if(!require('node:fs').existsSync(file))throw Error('Start Clearleaf first.');
const store=new Store(file);
try {
  let {built,waiting}=store.rebuild(),total=built;
  while(built&&waiting){({built,waiting}=store.publish());total+=built;}
  console.log('Wiki pages rebuilt:',total,'Waiting for indexing:',waiting);
} finally {store.close();}
