import CoreImage
import AppKit
import WebKit
import UniformTypeIdentifiers

let accountURL = URL(string:"https://word-isle-backup.prettyblimp17.chatgpt.site/mac.html")!
let website = URL(string:"https://hhhhhhhjia-code.github.io/word-isle/")!
let start = Bundle.main.resourceURL!.appendingPathComponent("web/index.html")

@MainActor
final class WordIsle: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    var window:NSWindow!
    var view:WKWebView!
    var account:WKWebView?
    var sheet:NSWindow?
    var pending:[(Bool)->Void] = []
    var loading = false
    var connected = false
    var silent = false
    var needsLogin = false
    var authorizedPage = false
    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenu()
        let config=WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"isle")
        config.mediaTypesRequiringUserActionForPlayback=[]
        view=WKWebView(frame:.zero,configuration:config)
        view.navigationDelegate=self
        view.uiDelegate=self
        let screen=NSScreen.main?.visibleFrame ?? NSMakeRect(0,0,1200,820)
        window=NSWindow(contentRect:NSMakeRect(0,0,min(1160,screen.width-52),min(814,screen.height-60)),styleMask:[.titled,.resizable,.closable,.miniaturizable],backing:.buffered,defer:false)
        window.title="词屿 · 公开版"
        window.minSize=NSMakeSize(740,554)
        window.contentView=view
        window.isReleasedWhenClosed=false
        window.center()
        window.setFrameAutosaveName("WordIsleMain")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        load()
    }
    func applicationDidBecomeActive(_ notification: Notification){
        view?.evaluateJavaScript("if(typeof syncNow==='function')void syncNow()")
    }
    func load(){view.loadFileURL(start,allowingReadAccessTo:start.deletingLastPathComponent())}
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{
        if !flag{window.makeKeyAndOrderFront(nil)}
        return true
    }
    func webViewWebContentProcessDidTerminate(_ w:WKWebView){
        if w===view {load()} else {finish(false)}
    }
    func installMenu(){
        let bar=NSMenu()
        NSApp.mainMenu=bar
        func group(_ title:String)->NSMenu{
            let item=NSMenuItem()
            bar.addItem(item)
            let menu=NSMenu(title:title)
            item.submenu=menu
            return menu
        }
        func add(_ m:NSMenu,_ title:String,_ cmd:Selector,_ key:String){
            m.addItem(withTitle:title,action:cmd,keyEquivalent:key)
        }
        func local(_ m:NSMenu,_ name:String,_ id:String,_ key:String){
            let item=m.addItem(withTitle:name,action:#selector(performAction(_:)),keyEquivalent:key)
            item.target=self;item.representedObject=id
        }
        let app=group("词屿公开版")
        add(app,"关于词屿",#selector(NSApplication.orderFrontStandardAboutPanel(_:)),"")
        local(app,"学习设置…","settings",",")
        app.addItem(.separator())
        add(app,"隐藏词屿",#selector(NSApplication.hide(_:)),"h")
        add(app,"退出词屿",#selector(NSApplication.terminate(_:)),"q")
        let file=group("文件")
        local(file,"导入词库…","upload","o")
        local(file,"导出本地备份…","backup","s")
        local(file,"同步学习进度","sync","r")
        local(file,"云端备份与恢复…","cloud","b")
        file.addItem(.separator())
        add(file,"关闭窗口",#selector(NSWindow.performClose(_:)),"w")
        let edit=group("编辑")
        for (title,selector,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")]{
            add(edit,title,Selector(selector),key)
        }
        let study=group("学习")
        for (i,tab) in ["study","library","saved","stats"].enumerated(){
            local(study,["学习","词库","生词本","统计"][i],"nav|"+tab,String(i+1))
        }
        local(study,"快捷键","keys","/")
        let windows=group("窗口")
        NSApp.windowsMenu=windows
        add(windows,"最小化",#selector(NSWindow.performMiniaturize(_:)),"m")
        add(windows,"缩放",#selector(NSWindow.performZoom(_:)),"")
        let help=group("帮助")
        local(help,"在浏览器中打开公开版","website","")
        local(help,"在 iPhone 上安装…","mobile","")
    }
    @objc func performAction(_ item:NSMenuItem){
        guard let command=item.representedObject as? String else{return}
        if command=="website"{NSWorkspace.shared.open(website);return}
        window.makeKeyAndOrderFront(nil)
        guard window.attachedSheet==nil else{return}
        if command=="mobile"{
            let alert=NSAlert()
            alert.messageText="在 iPhone 上打开词屿"
            alert.informativeText="用相机扫码，在 Safari 打开公开版。轻点共享，选择「添加到主屏幕」，打开「作为网页 App 打开」。\n\n两端登录同一个账号并开启同步，打开「统计」查看同步状态。"
            let image=NSImageView(frame:NSMakeRect(0,0,260,236))
            if let code=CIFilter(name:"CIQRCodeGenerator",parameters:["inputMessage":Data(website.absoluteString.utf8),"inputCorrectionLevel":"M"])?.outputImage {
                let pixels=code.transformed(by:CGAffineTransform(scaleX:12,y:12))
                let padded=pixels.composited(over:CIImage(color:.white).cropped(to:pixels.extent.insetBy(dx:-48,dy:-48)))
                if let qr=CIContext().createCGImage(padded,from:padded.extent){
                    image.image=NSImage(cgImage:qr,size:NSMakeSize(236,236))
                }
            }
            image.imageScaling = .scaleProportionallyUpOrDown
            alert.accessoryView=image;alert.addButton(withTitle:"完成")
            alert.beginSheetModal(for:window)
            return
        }
        view.callAsyncJavaScript("if (typeof act === 'function') act(command)",arguments:["command":command],in:nil,in:.page,completionHandler:nil)
    }
    func webView(_ w:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        guard let url=action.request.url else{return decisionHandler(.cancel)}
        if w===view{
            if url.isFileURL && url.standardizedFileURL.path==start.standardizedFileURL.path && action.targetFrame?.isMainFrame==true{return decisionHandler(.allow)}
            if action.navigationType == .linkActivated {
                if ["https","http"].contains(url.scheme ?? "") {NSWorkspace.shared.open(url)}
                if url.isFileURL && url.pathExtension=="txt" && url.deletingLastPathComponent().path==start.deletingLastPathComponent().path {NSWorkspace.shared.open(url)}
            }
            return decisionHandler(.cancel)
        }
        guard url.scheme=="https"||url.absoluteString=="about:blank" else{return decisionHandler(.cancel)}
        if action.targetFrame==nil {
            if loading && sheet != nil { w.load(URLRequest(url:url)) }
            else {NSWorkspace.shared.open(url)}
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }
    func webView(_ w:WKWebView,runOpenPanelWith params:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void){
        guard w===view else{return completionHandler(nil)}
        let panel=NSOpenPanel()
        panel.canChooseDirectories=false;panel.allowsMultipleSelection=false
        panel.allowedContentTypes=[.json,.commaSeparatedText,.tabSeparatedText,.plainText]
        panel.beginSheetModal(for:window){r in completionHandler(r == .OK ? panel.urls:nil)}
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
        guard message.webView===view,message.frameInfo.isMainFrame,view.url?.path==start.path,let body=message.body as? [String:String] else{return replyHandler(nil,"请求无效")}
        if let name=body["file"],let data=body["data"],["csv","json"].contains((name as NSString).pathExtension){
            let save=NSSavePanel()
            save.nameFieldStringValue=(name as NSString).lastPathComponent
            save.beginSheetModal(for:window){result in
                guard result == .OK,let url=save.url else{return replyHandler(false,nil)}
                do{try data.write(to:url,atomically:true,encoding:.utf8);replyHandler(true,nil)}
                catch{replyHandler(nil,"保存失败")}
            }
            return
        }
        guard let path=body["path"],path.isEmpty||path.range(of:"^/sync([?]v=[a-f0-9-]{1,100})?$",options:.regularExpression) != nil||path.range(of:"^/[a-f0-9-]{36}$",options:.regularExpression) != nil else{return replyHandler(nil,"备份路径无效")}
        connect(quiet:body["quiet"]=="1"){[weak self] ok in
            guard let self,ok,let web=self.account,web.url==accountURL else{return replyHandler(nil,self?.needsLogin==true ? "LOGIN":"连接失败")}
            let js="""
              if (location.href !== expected) throw new Error('account');
              const tag=document.querySelector('meta[name="isle-account"]')?.content;
              if(!tag)throw new Error('session');
              const res=await fetch('/api/backups'+path,{method:raw?'POST':'GET',headers:{'X-Isle-Account':tag,'X-Word-Isle':'1','Content-Type':'application/json'},cache:'no-store',body:raw||undefined,redirect:'error'});
              if(!res.ok || !res.headers.get('content-type')?.includes('application/json'))throw new Error('session');
              return await res.text();
              """
            web.callAsyncJavaScript(js,arguments:["path":path,"raw":body["raw"] ?? "","expected":accountURL.absoluteString],in:nil,in:.defaultClient){result in
                switch result{
                case .success(let value):replyHandler(value,nil)
                case .failure:self.connected=false;replyHandler(nil,"LOGIN")
                }
            }
        }
    }
    func connect(quiet:Bool,_ completion:@escaping(Bool)->Void){
        if connected,authorizedPage,account?.url==accountURL{return completion(true)}
        pending.append(completion)
        if loading{if !quiet{silent=false};return}
        needsLogin=false
        silent=quiet
        loading=true
        let web=account ?? WKWebView(frame:.zero)
        web.navigationDelegate=self
        account=web
        authorizedPage=false
        DispatchQueue.main.asyncAfter(deadline:.now()+10){ [weak self,weak web] in
            guard let self, self.account===web,self.loading, self.silent else{return}
            self.needsLogin=true
            self.finish(false)
        }
        web.load(URLRequest(url:accountURL,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:30))
    }
    func webView(_ w:WKWebView, decidePolicyFor response:WKNavigationResponse,decisionHandler:@escaping (WKNavigationResponsePolicy)->Void){
        if w===account,response.isForMainFrame,let http=response.response as? HTTPURLResponse {
            authorizedPage=http.url==accountURL && http.statusCode==200
            if silent && (http.statusCode==401 || http.statusCode==403 || http.url?.host != accountURL.host){
                needsLogin=true
                decisionHandler(.cancel)
                DispatchQueue.main.async { if self.loading && self.silent { self.finish(false) } }
                return
            }
        }
        decisionHandler(.allow)
    }
    func webView(_ w:WKWebView,didCommit navigation:WKNavigation!){
        guard w===account,!authorizedPage,loading,sheet==nil else{return}
        needsLogin=true
        if silent {finish(false);return}
        let panel=NSWindow(contentRect:NSMakeRect(0,0,560,min(625,window.frame.height-85)),styleMask:[.titled],backing:.buffered,defer:false)
        sheet=panel
        panel.title="登录词屿账号"
        let root=panel.contentView!
        let cancel=NSButton(title:"取消登录",target:self,action:#selector(cancelLogin))
        cancel.keyEquivalent="\u{1b}"
        for item in [w,cancel] as [NSView]{root.addSubview(item);item.translatesAutoresizingMaskIntoConstraints=false}
        NSLayoutConstraint.activate([w.topAnchor.constraint(equalTo:root.topAnchor),w.leftAnchor.constraint(equalTo:root.leftAnchor),w.rightAnchor.constraint(equalTo:root.rightAnchor),w.bottomAnchor.constraint(equalTo:cancel.topAnchor,constant:-10),cancel.trailingAnchor.constraint(equalTo:root.trailingAnchor,constant:-16),cancel.bottomAnchor.constraint(equalTo:root.bottomAnchor,constant:-12)])
        window.beginSheet(panel)
    }
    @objc func cancelLogin(){finish(false)}
    func finish(_ ok:Bool){
        if let sheet{window.endSheet(sheet);account?.removeFromSuperview();self.sheet=nil}
        connected=ok;loading=false
        // Retain one account WebView for the lifetime of the app. Destroying a
        // provisional page inside a response policy callback crashes WebKit.
        if !ok{authorizedPage=false}
        let queue=pending;pending=[]
        for callback in queue{callback(ok)}
    }
    func webView(_ w:WKWebView,didFinish navigation:WKNavigation!){
        if w===account,w.url==accountURL,authorizedPage {needsLogin=false;finish(true)}
        else if w===account, w.url?.host==accountURL.host,loading {
            if w.url?.path=="/" {w.load(URLRequest(url:accountURL))}
            else if sheet==nil {needsLogin=true;finish(false)}
        }
    }
    func webView(_ w:WKWebView,didFail navigation:WKNavigation!,withError error:Error){handle(w,error)}
    func webView(_ w:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){handle(w,error)}
    func handle(_ w:WKWebView,_ error:Error){
        if w===account,(error as NSError).code != NSURLErrorCancelled {finish(false)}
    }
}
MainActor.assumeIsolated {
let app=NSApplication.shared
let delegate=WordIsle()
app.setActivationPolicy(.regular)
app.delegate=delegate
app.run()
}
