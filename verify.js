module.exports=require('./src/windows/vehicles.cjs');
if(require.main===module){
  const net=require('node:net');
  const id=require('node:crypto').createHash('sha256').update(__dirname.toLowerCase()).digest('hex').slice(0,20);
  const lock=net.createServer(socket=>socket.destroy());
  lock.on('error',e=>{
    console.error(e.code==='EADDRINUSE'?'已有查验窗口在运行，请先按 F8 保存并退出。':e.message);
    process.exitCode=1;
  });
  lock.listen('\\\\.\\pipe\\invoice-check-'+id,async()=>{
    try{await module.exports.main()}
    catch(e){console.error(e.message);process.exitCode=1}
    finally{lock.close()}
  });
}
