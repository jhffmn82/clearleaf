'use strict';

// Import and backlog triggers are explicit. Neither a constructor nor a timer
// initiates a transfer, and no plaintext credential is cached here.
class AutoExtract {
  #checking=false;
  constructor(store,credentials){
    this.store=store;
    this.credentials=credentials;
  }
  async #read(){
    try{
      const key=await this.credentials.read();
      return typeof key==='string'&&/^[\x21-\x7e]{1,1024}$/.test(key)?key:'';
    }catch{
      // Credential storage failures must not disclose provider or OS details.
      return '';
    }
  }
  async imported(result){
    const queue=this.store.extraction;
    const response={...result,autoQueued:0,keySaved:this.credentials.saved(),autoError:false};
    if(!response.keySaved||!result.jobs?.length||queue.closed||queue.stopping)return response;
    const key=await this.#read();
    response.keySaved=this.credentials.saved();
    if(!response.keySaved)return response;
    if(!key)response.autoError=true;
    else response.autoQueued=queue.enqueue(result.jobs,key).accepted;
    return response;
  }
  async all(){
    const queue=this.store.extraction;
    const idle={accepted:0};
    if(this.#checking||queue.closed||queue.active||queue.stopping||!this.credentials.saved())return idle;
    const query=this.store.stmt("SELECT id FROM extraction WHERE active=1 AND state IN ('pending','failed') ORDER BY id");
    if(!query.get())return idle;
    this.#checking=true;
    try{
      const previous=queue.done;
      const key=await this.#read();
      // A different run may have started and even stopped while the OS was
      // unlocking the credential. Do not immediately retry its failed jobs.
      if(!key||!this.credentials.saved()||queue.closed||queue.active||queue.stopping||previous!==queue.done)return idle;
      return queue.enqueue(Array.from(query.iterate(),row=>row.id),key);
    }finally{
      this.#checking=false;
    }
  }
}

module.exports={AutoExtract};
