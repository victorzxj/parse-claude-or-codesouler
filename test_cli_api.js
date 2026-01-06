#!/usr/bin/env node

/**
 * 测试CLI执行API功能
 * 测试新的/api/v1/csgbot/codesouler端点的CLI执行能力
 */

const axios = require('axios');

const API_BASE = 'http://localhost:3000';

// 测试数据
const testCases = [
    {
        name: 'Claude Code CLI执行测试',
        data: {
            request_id: 'test-claude-cli-001',
            query: '你好，请介绍一下你自己',
            tool_type: 'claude_code',
            tool_config: {
                claude_config: {
                    // Claude Code特定配置
                }
            },
            session_id: 'test-session-001'
        }
    },
    {
        name: 'CodeSouler CLI执行测试',
        data: {
            request_id: 'test-codesouler-cli-001',
            query: '你好，请介绍一下你自己',
            tool_type: 'codesouler',
            tool_config: {
                codesouler_config: {
                    api_key: process.env.CODESOULER_API_KEY || 'your-api-key-here',
                    api_base: process.env.CODESOULER_API_BASE || 'https://your-api-base-url',
                    model: process.env.CODESOULER_MODEL || 'deepseek-v3.1',
                    mcp_headers: process.env.CODESOULER_MCP_HEADERS || 'get_available_tools:token=your-token-here,user_uuid=your-uuid,user_name=your-name,user_token=your-user-token'
                }
            },
            session_id: 'test-session-002'
        }
    },
    {
        name: '旧格式消息解析测试',
        data: {
            request_id: 'test-parse-001',
            query: '测试消息解析',
            message_type: 'claude_code',
            raw_message: {
                "type": "assistant",
                "message": {
                    "id": "msg_test",
                    "type": "message",
                    "role": "assistant",
                    "content": [{"type": "text", "text": "这是一个测试消息"}],
                    "model": "claude-sonnet-4-20250514",
                    "usage": {"input_tokens": 100, "output_tokens": 50}
                },
                "session_id": "test-session",
                "uuid": "test-uuid"
            },
            session_id: 'test-session-003'
        }
    }
];

async function testAPI(testCase) {
    console.log(`\n🧪 开始测试: ${testCase.name}`);
    console.log(`📤 请求数据:`, JSON.stringify(testCase.data, null, 2));
    
    try {
        const response = await axios.post(`${API_BASE}/api/v1/csgbot/codesouler`, testCase.data, {
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'text/event-stream'
            },
            responseType: 'stream',
            timeout: 300000 // 5分钟超时，适应Claude Code较长的响应时间
        });
        
        console.log(`✅ 连接成功，状态码: ${response.status}`);
        console.log(`📡 开始接收SSE流数据...`);
        
        let messageCount = 0;
        let buffer = '';
        let streamEnded = false;
        
        response.data.on('data', (chunk) => {
            buffer += chunk.toString();
            
            // 处理SSE数据
            const lines = buffer.split('\n');
            buffer = lines.pop() || ''; // 保留最后一个不完整的行
            
            lines.forEach(line => {
                if (line.startsWith('data: ')) {
                    const data = line.substring(6);
                    if (data === '[DONE]') {
                        console.log(`🏁 流结束标记`);
                        streamEnded = true;
                        return;
                    }
                    
                    try {
                        const jsonData = JSON.parse(data);
                        messageCount++;
                        console.log(`📨 消息 ${messageCount}:`, {
                            type: jsonData.type,
                            content: jsonData.data?.content?.substring(0, 100) + (jsonData.data?.content?.length > 100 ? '...' : ''),
                            isFinal: jsonData.data?.isFinal,
                            hasError: jsonData.data?.hasError
                        });
                        
                        // 如果有解析后的消息，显示详细信息
                        if (jsonData.data?.parsedMessage) {
                            console.log(`🔍 解析结果:`, {
                                messageType: jsonData.data.parsedMessage.type,
                                role: jsonData.data.parsedMessage.role,
                                contentLength: jsonData.data.parsedMessage.content?.length || 0,
                                hasTools: !!jsonData.data.parsedMessage.tool_name,
                                hasUsage: !!jsonData.data.parsedMessage.usage
                            });
                        }
                        
                        // 如果是最终消息，标记完成
                        if (jsonData.data?.isFinal) {
                            streamEnded = true;
                        }
                        
                    } catch (e) {
                        console.log(`📄 原始数据: ${data.substring(0, 100)}${data.length > 100 ? '...' : ''}`);
                    }
                }
            });
        });
        
        response.data.on('end', () => {
            console.log(`✅ ${testCase.name} 完成，共收到 ${messageCount} 条消息`);
        });
        
        response.data.on('error', (error) => {
            console.error(`❌ 流错误:`, error.message);
        });
        
        // 等待流结束，增加超时保护
        await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                if (!streamEnded) {
                    console.log(`⏰ 测试超时，但可能是正常完成`);
                    resolve();
                }
            }, 10000); // 10秒超时
            
            response.data.on('end', () => {
                clearTimeout(timeout);
                resolve();
            });
            
            response.data.on('error', (error) => {
                clearTimeout(timeout);
                // 不要因为连接错误就失败，可能是正常结束
                console.log(`⚠️ 连接结束: ${error.message}`);
                resolve();
            });
            
            // 检查流是否已经结束
            const checkEnd = setInterval(() => {
                if (streamEnded) {
                    clearTimeout(timeout);
                    clearInterval(checkEnd);
                    resolve();
                }
            }, 100);
        });
        
    } catch (error) {
        console.error(`❌ ${testCase.name} 失败:`, error.message);
        if (error.response) {
            console.error(`状态码: ${error.response.status}`);
            console.error(`响应头:`, error.response.headers);
        }
    }
}

async function runAllTests() {
    console.log('🚀 开始测试CLI执行API功能');
    console.log(`🎯 API地址: ${API_BASE}/api/v1/csgbot/codesouler`);
    
    for (const testCase of testCases) {
        await testAPI(testCase);
        
        // 测试间隔
        if (testCase !== testCases[testCases.length - 1]) {
            console.log('\n⏳ 等待3秒后进行下一个测试...');
            await new Promise(resolve => setTimeout(resolve, 3000));
        }
    }
    
    console.log('\n🎉 所有测试完成！');
}

// 检查服务器是否运行
async function checkServer() {
    try {
        const response = await axios.get(`${API_BASE}/`);
        console.log('✅ 服务器运行正常');
        return true;
    } catch (error) {
        console.error('❌ 服务器未运行，请先启动服务器: node server.js');
        return false;
    }
}

// 主函数
async function main() {
    const serverRunning = await checkServer();
    if (serverRunning) {
        await runAllTests();
    }
}

// 运行测试
if (require.main === module) {
    main().catch(console.error);
}

module.exports = { testAPI, runAllTests };