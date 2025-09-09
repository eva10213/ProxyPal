import axios from "axios"
import express, { response } from "express"
import bodyParser from "body-parser";
import https from "https"
import dotenv from "dotenv"
dotenv.config();
const app = express();
const API_URL = "https://api.proxykingdom.com/proxy"
const token = process.env.ProxyKingdom_API_TOKEN
const protocol = "http"
const agent = new https.Agent({rejectUnauthorized: false})

//express中間件設定
app.use(express.static('public'));
app.use(bodyParser.urlencoded({extended: true}));

//從proxykingdom API 拿 proxy
async function getProxyData() {
    try {
        const config = {
            httpsAgent:agent
        }
        const proxyInfo = await axios.get(API_URL +"?protocol=" + protocol +"&token=" + token, config)
        
        let proxy =  {
            protocol: proxyInfo.data.protocol.toLowerCase(),
            host: proxyInfo.data.address,
            port:proxyInfo.data.port,
        }
        console.log(`${proxy.protocol}://${proxy.host}:${proxy.port}`);
        return {success: true, data: proxy}
    
    } catch (error) {
        console.log(error)
        if (error.code == "ETIMEDOUT"){
            console.log("proxy伺服器逾時")
            return {success: false, data: null}
        }
        else if (error.code == "CERT_HAS_EXPIRED"){
            console.log("憑證有問題, nodejs不給過")
            throw new Error("憑證問題")
        }
        else if (error.status == 429){
            throw new Error("proxy API 免費餘額用完了")
        }
        else {
            
            throw new Error("proxy API 未知錯誤: " + error.code)
        }   
    }
}

//請proxy轉發使用者請求
async function sendReqToProxy(req, time , maxTimes = 3) {
    let proxyResult = await getProxyData();
    let retryTimes = 0;

    //伺服器逾時的話 會重試3次 
    while (!proxyResult.success && retryTimes < 2){
        proxyResult = getProxyData();
        retryTimes += 1;
    }
    if (retryTimes >= 2){
        console.log("抓取proxy重試超過3次, 請稍後再試")
        throw new Error("proxy API 伺服器不穩 請稍後再試")
    }

    //請求配置
    let reqConfig = {
        proxy: proxyResult.data,
        headers: req.headers,
    };

    //向proxy發送轉發請求
    while (time < maxTimes){
        try {
            let response;
            switch (req.method) {
                case "GET":
                    response = await axios.get(req.url,reqConfig)
                    break;
                case "POST":
                    response = await axios.post(req.url, req.data, reqConfig)
                    break;        
                default:
                    response = "暫不支援此Method"
                    break;
            }
           console.log("response:" + response.data)
            return {response: response.data, proxyInfo: reqConfig.proxy}            
            
        } catch (error) {
            if (error.code == "ETIMEDOUT") {
                let proxy = reqConfig.proxy;
                console.log(`重試第${time}次發送USER請求至proxy (${proxy.protocol}:\\${proxy.host}:${proxy.port})`)
                time += 1;
            }
            else if (error.status == 429){
                throw error
            }
            else {
                console.log(error)
                throw new Error("proxy轉發請求-未知錯誤" + error.code)
            }
        }
    }
    throw new Error(`此代理無法使用: ${proxy.protocol}:\\\\${proxy.host}:${proxy.port}`)
}

app.get("/", (req, res) => {
    try {
        res.render("index.ejs", {response:"還沒發送請求喔!", proxyInfo:"尚未拿到proxy"});
        
    } catch (error) {
        console.log(error);
        res.status(500);
    }
})

app.post("/proxy", async (req, res) => {
    try {
        let headersObj = {}
        if (req.body.headers.trim() != ""){
            headersObj = JSON.parse(req.body.headers.trim())
        }
        
        let reqData = {
            method: req.body.method,
            url: req.body.url,
            data: req.body.data || null,
            headers: headersObj
        }    
        console.log(JSON.stringify(reqData))
  
        let result = await sendReqToProxy(reqData, 0);
        res.render("index.ejs", {response: JSON.stringify(result.response), 
            proxyInfo: JSON.stringify(result.proxyInfo)
        });        

    } catch (error) {
        console.log("error: " + error)
        res.render("index.ejs", {response: JSON.stringify(error.message), proxyInfo:null})
    }


})

app.listen(process.env.PORT, ()=> {
    console.log("sever run on port " + process.env.PORT)
})