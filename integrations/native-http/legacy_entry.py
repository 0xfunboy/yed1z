"""Start the operator's existing controller with admission on its switch and stop handlers."""
import os
import runpy
import sys
from yed1z_native_ingress import install

target=os.environ["YED1Z_NATIVE_CONTROL_PATH"]
if len(sys.argv)!=2 or os.path.realpath(sys.argv[1])!=target or not os.path.isabs(target):
    raise SystemExit("The configured native control program must match the service entrypoint.")
install()
# Child model runtimes retain their own startup, HTTP handlers and authentication.
os.environ.pop("YED1Z_NATIVE_ADMISSION_TOKEN",None)
sys.path[0]=os.path.dirname(target)
sys.argv=[target]
runpy.run_path(target,run_name="__main__")
