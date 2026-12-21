import os,sys,runpy
sys.argv.pop(0)
sys.path.insert(0,os.path.dirname(sys.argv[0]))
if os.name=='nt' and not hasattr(os,'fchmod'):
    os.fchmod=lambda fd,mode: None
runpy.run_path(sys.argv[0],run_name='__main__')
