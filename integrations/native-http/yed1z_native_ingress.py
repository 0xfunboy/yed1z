"""Transport integration for the existing accelerator switch/stop HTTP handler."""
import hmac
import http.client
import http.server
import json
import os
import sys
import threading
from urllib.parse import urlsplit

PORT = int(os.environ["YED1Z_NATIVE_ADMISSION_PORT"])
TOKEN = os.environ["YED1Z_NATIVE_ADMISSION_TOKEN"]
ORIGINAL = os.environ["YED1Z_LIFECYCLE_TOKEN"]
if len(TOKEN) < 32 or len(ORIGINAL) < 24:
    raise RuntimeError("native admission credentials required")

def broker(path, data):
    conn=http.client.HTTPConnection("127.0.0.1",PORT,timeout=8)
    try:
        conn.request("POST",path,json.dumps(data),{"Content-Type":"application/json","Authorization":"Bearer "+TOKEN})
        response=conn.getresponse()
        return response.status,json.loads(response.read(8192))
    finally:conn.close()

def reject(h,status,code):
    data=json.dumps({"error":{"code":code,"message":"The node cannot currently admit this lifecycle operation."}}).encode()
    h.send_response(status);h.send_header("Content-Type","application/json");h.send_header("Content-Length",str(len(data)))
    h.send_header("Connection","close");h.end_headers();h.wfile.write(data);h.close_connection=True
    return False

class Acknowledgement:
    def __init__(self,raw):
        self.raw=raw;self.body=bytearray();self.lost=False
    def write(self,chunk):
        try:result=self.raw.write(chunk)
        except BaseException:self.lost=True;raise
        if len(self.body)+len(chunk)<=16384:self.body.extend(chunk)
        else:self.lost=True
        return result
    def __getattr__(self,name):return getattr(self.raw,name)

def install():
    base=http.server.BaseHTTPRequestHandler
    parse,handle,status,end,header=base.parse_request,base.handle_one_request,base.send_response_only,base.end_headers,base.send_header
    def guarded_parse(h):
        if not parse(h):return False
        path=urlsplit(h.path).path
        if h.command!="POST" or path not in ("/stop","/api/stop","/switch","/api/switch"):return True
        action=path.rsplit("/",1)[1]
        bearer=h.headers.get("Authorization","")
        delegated=bearer.startswith("Bearer yed1z-native-v1.") and h.client_address[0]=="127.0.0.1"
        if not delegated and not hmac.compare_digest(bearer,"Bearer "+ORIGINAL):return True
        try:
            pid,tid=os.getpid(),threading.get_native_id()
            with open("/proc/%d/task/%d/stat"%(pid,tid)) as f:start=f.read().rsplit(")",1)[1].split()[19]
            fields={"action":action,"pid":pid,"tid":tid,"start":start,"enginePids":sys.modules["__main__"].engine_pids()}
        except Exception:return reject(h,503,"NATIVE_EXECUTOR_UNVERIFIED")
        if delegated:
            try:code,ticket=broker("/parent",dict(fields,delegation=bearer[7:]))
            except Exception:return reject(h,503,"NATIVE_BROKER")
            if code!=200:return reject(h,code,ticket.get("code","NATIVE_ADMISSION"))
            # Preserve the credential expected by the original handler.
            h.headers.replace_header("Authorization","Bearer "+ORIGINAL)
            h._yed_ticket=ticket;h._yed_observe=True
            return True
        try:code,ticket=broker("/begin",fields)
        except Exception:return reject(h,503,"NATIVE_BROKER")
        if code!=201:return reject(h,code,ticket.get("code","NATIVE_ADMISSION"))
        h._yed_ticket=ticket;h._yed_observe=True
        return True
    def noted_status(h,code,message=None):
        h._yed_status=code
        return status(h,code,message)
    def noted_end(h):
        if getattr(h,"_headers_buffer",None):
            header(h,"X-Yed1z-Native-Admission","1")
            if h._yed_ticket:
                header(h,"X-Yed1z-Job-Id",h._yed_ticket['id']);header(h,"X-Yed1z-Node-Generation",str(h._yed_ticket['generation']))
        result=end(h)
        if h._yed_observe and not h._yed_writer:h._yed_writer=Acknowledgement(h.wfile);h.wfile=h._yed_writer
        return result
    def observed_handle(h):
        h._yed_ticket=h._yed_writer=None;h._yed_observe=False;h._yed_status=0
        try:return handle(h)
        finally:
            writer=h._yed_writer
            if writer:h.wfile=writer.raw
            if h._yed_ticket and h._yed_observe:
                try:data=json.loads(writer.body) if writer else {}
                except Exception:data={}
                proc=getattr(sys.modules["__main__"],"ENGINE_PROCESS",None)
                proof={"http":h._yed_status,"transportLost":not writer or writer.lost,"ok":data.get("ok") is True,"launchedPid":getattr(proc,"pid",None),
                       "warm":"già attivo su porta" in str(data.get("message","")),"target":str(data.get("target",""))[:200]}
                try:broker("/settle",dict(h._yed_ticket,proof=proof))
                except Exception:pass # Lost receipt keeps admission blocked.
    base.parse_request=guarded_parse;base.handle_one_request=observed_handle;base.send_response_only=noted_status;base.end_headers=noted_end
