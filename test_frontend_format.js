#!/usr/bin/env node

/**
 * 测试前端兼容的响应格式
 */

const axios = require('axios');

const API_BASE = 'http://localhost:3000';

async function testFrontendCompatibleFormat() {
    console.log('🧪 测试前端兼容的响应格式');
    
    const testData = {
        request_id: 'test-frontend-001',
        query: '你好，请介绍一下你自己',
        tool_type: 'claude_code',
        tool_config: {
            claude_config: {}
        },
        session_id: 'test-session-001'
    };
    
    console.log(`📤 发送请求:`, JSON.stringify(testData, null, 2));
    
    try {
        const response = await axios.post(`${API_BASE}/api/v1/csgbot/codesouler`, testData, {
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'text/event-stream'
            },
            responseType: 'stream',
            timeout: 60000
        });
        
        console.log(`✅ 连接成功，状态码: ${response.status}`);
        console.log(`📡 开始接收SSE流数据...`);
        
        let messageCount = 0;
        let buffer = '';
        let frontendCompatibleMessages = [];
        
        response.data.on('data', (chunk) => {
            buffer += chunk.toString();
            
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            
            lines.forEach(line => {
                if (line.startsWith('data: ')) {
                    const data = line.substring(6);
                    if (data === '[DONE]') {
                        console.log(`🏁 流结束标记`);
                        return;
                    }
                    
                    try {
                        const jsonData = JSON.parse(data);
                        messageCount++;
                        
                        console.log(`📨 消息 ${messageCount}:`, {
                            type: jsonData.type,
                            hasContent: !!jsonData.content,
                            hasAnswer: !!jsonData.answer,
                            messageType: jsonData.messageType,
                            isFinal: jsonData.isFinal
                        });
                        
                        // 验证前端期望的格式
                        let isCompatible = false;
                        let contentToAdd = '';
                        
                        if (jsonData.type === 'reasoning' && jsonData.content) {
                            contentToAdd = jsonData.content.replace(/\\n/g, '\n');
                            isCompatible = true;
                            console.log(`✅ 前端兼容 - reasoning 类型`);
                        } else if (jsonData.type === 'tool_call' && jsonData.content) {
                            contentToAdd = jsonData.content.replace(/\\n/g, '\n');
                            isCompatible = true;
                            console.log(`✅ 前端兼容 - tool_call 类型`);
                        } else if (jsonData.type === 'content' && jsonData.answer) {
                            contentToAdd = jsonData.answer.replace(/\\n/g, '\n');
                            isCompatible = true;
                            console.log(`✅ 前端兼容 - content 类型`);
                        } else if (jsonData.messageType === 'text' && jsonData.content) {
                            contentToAdd = jsonData.content.replace(/\\n/g, '\n');
                            isCompatible = true;
                            console.log(`✅ 前端兼容 - messageType text`);
                        }
                        
                        if (isCompatible) {
                            frontendCompatibleMessages.push({
                                type: jsonData.type,
                                content: contentToAdd,
                                messageType: jsonData.messageType
                            });
                            console.log(`📝 内容预览: ${contentToAdd.substring(0, 100)}...`);
                        } else {
                            console.log(`❌ 前端不兼容的格式:`, jsonData);
                        }
                        
                    } catch (e) {
                        console.log(`📄 原始数据: ${data.substring(0, 100)}...`);
                    }
                }
            });
        });
        
        response.data.on('end', () => {
            console.log(`\n✅ 测试完成`);
            console.log(`📊 总消息数: ${messageCount}`);
            console.log(`📊 前端兼容消息数: ${frontendCompatibleMessages.length}`);
            console.log(`📊 兼容率: ${((frontendCompatibleMessages.length / messageCount) * 100).toFixed(1)}%`);
            
            if (frontendCompatibleMessages.length > 0) {
                console.log(`\n🎉 前端兼容性测试通过！`);
            } else {
                console.log(`\n❌ 前端兼容性测试失败！`);
            }
        });
        
        response.data.on('error', (error) => {
            console.error(`❌ 流错误:`, error.message);
        });
        
    } catch (error) {
        console.error(`❌ 测试失败:`, error.message);
        if (error.response) {
            console.error(`状态码: ${error.response.status}`);
        }
    }
}

// 检查服务器是否运行
async function checkServer() {
    try {
        const response = await axios.get(`${API_BASE}/`);
        console.log('✅ 服务器运行正常');
        return true;
    } catch (error) {
        console.error('❌ 服务器未运行，请先启动服务器');
        return false;
    }
}

async function main() {
    const serverRunning = await checkServer();
    if (serverRunning) {
        await testFrontendCompatibleFormat();
    }
}

if (require.main === module) {
    main().catch(console.error);
}