const express = require('express');
const cors = require('cors');
const path = require('path');
const { spawn, exec, execSync } = require('child_process');
const fs = require('fs');

const app = express();
const PORT = 3000;

// 中间件
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.text({ limit: '10mb' }));
// API服务器 - 无静态文件服务

// 根路径API信息
app.get('/', (req, res) => {
    res.json({
        message: 'Claude Code & CodeSouler API Server',
        version: '1.0.0',
        endpoints: {
            'POST /api/v1/csgbot/codesouler': 'CLI执行和消息解析API'
        },
        status: 'running'
    });
});

// 存储SSE连接的客户端
const sseClients = new Set();

// SSE端点
app.get('/api/stream', (req, res) => {
    console.log('🔗 新的SSE连接已建立');
    
    // 设置SSE头部
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Cache-Control'
    });
    
    // 添加到客户端列表
    sseClients.add(res);
    
    // 发送连接确认
    res.write(`data: ${JSON.stringify({
        type: 'connection',
        message: '已连接到消息解析服务器',
        timestamp: new Date().toISOString()
    })}\n\n`);
    
    // 处理连接关闭
    req.on('close', () => {
        console.log('❌ SSE连接已断开');
        sseClients.delete(res);
    });
    
    req.on('error', (error) => {
        console.error('SSE错误:', error);
        sseClients.delete(res);
    });
});

// 广播消息到所有SSE客户端
function broadcastToClients(data) {
    const message = `data: ${JSON.stringify(data)}\n\n`;
    sseClients.forEach(client => {
        try {
            client.write(message);
        } catch (error) {
            console.error('发送SSE消息失败:', error);
            sseClients.delete(client);
        }
    });
}

// HTTP API端点 - 接收命令行数据
app.post('/api/messages', (req, res) => {
    try {
        let messages;
        
        // 处理不同的数据格式
        if (typeof req.body === 'string') {
            // 如果是字符串，尝试按行分割并解析JSON
            const lines = req.body.split('\n').filter(line => line.trim());
            messages = lines.map(line => {
                try {
                    return JSON.parse(line);
                } catch (e) {
                    return { raw: line, error: 'Invalid JSON' };
                }
            });
        } else if (Array.isArray(req.body)) {
            messages = req.body;
        } else {
            messages = [req.body];
        }
        
        console.log(`📨 接收到 ${messages.length} 条消息`);
        
        // 广播到所有WebSocket客户端
        broadcastToClients({
            type: 'messages',
            data: messages,
            timestamp: new Date().toISOString(),
            count: messages.length
        });
        
        res.json({
            success: true,
            message: `成功接收并广播 ${messages.length} 条消息`,
            count: messages.length,
            clients: sseClients.size
        });
        
    } catch (error) {
        console.error('处理消息时出错:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// 获取服务器状态
app.get('/api/status', (req, res) => {
    res.json({
        server: 'running',
        clients: sseClients.size,
        timestamp: new Date().toISOString(),
        ports: {
            http: PORT,
            sse: `${PORT}/api/stream`
        }
    });
});

// 清空所有客户端的消息
app.post('/api/clear', (req, res) => {
    broadcastToClients({
        type: 'clear',
        timestamp: new Date().toISOString()
    });
    
    res.json({
        success: true,
        message: '已清空所有客户端消息'
    });
});

// 发送测试消息
app.post('/api/test', (req, res) => {
    const testMessages = [
        {
            "type": "system",
            "subtype": "init",
            "cwd": "/test/path",
            "session_id": "test-session-123",
            "tools": ["read_file", "write_file", "execute_command"],
            "model": "test-model",
            "uuid": "test-uuid-123"
        },
        {
            "type": "assistant",
            "message": {
                "id": "test-msg-1",
                "type": "message",
                "role": "assistant",
                "content": [{"type": "text", "text": "这是一条测试消息"}]
            },
            "session_id": "test-session-123",
            "uuid": "test-uuid-456"
        }
    ];
    
    broadcastToClients({
        type: 'messages',
        data: testMessages,
        timestamp: new Date().toISOString(),
        count: testMessages.length,
        isTest: true
    });
    
    res.json({
        success: true,
        message: '已发送测试消息',
        count: testMessages.length
    });
});

// ============================================================================
// 统一的CodeSouler API端点 - 供其他Web系统调用
// ============================================================================

// 消息解析函数
function parseMessage(messageType, rawMessage) {
    const timestamp = new Date().toISOString();
    const messageId = `${messageType}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    
    const parsed = {
        id: messageId,
        timestamp: timestamp,
        type: messageType,
        subtype: rawMessage.subtype || null,
        role: null,
        content: null,
        tool_name: null,
        tool_input: null,
        tool_output: null,
        session_id: rawMessage.session_id || null,
        model: null,
        usage: null,
        error: null,
        raw_data: rawMessage
    };
    
    const msgType = rawMessage.type || 'unknown';
    
    if (msgType === 'system') {
        // 跳过系统初始化消息，不生成内容
        parsed.content = null;
        parsed.model = rawMessage.model;
    } else if (msgType === 'assistant') {
        const messageData = rawMessage.message || {};
        const contentList = messageData.content || [];
        
        if (contentList.length > 0) {
            const firstContent = contentList[0];
            if (firstContent.type === 'text') {
                parsed.content = firstContent.text || '';
                parsed.role = 'assistant';
            } else if (firstContent.type === 'tool_use') {
                parsed.tool_name = firstContent.name;
                parsed.tool_input = firstContent.input || {};
                parsed.content = `调用工具: ${parsed.tool_name}`;
            }
        }
        
        parsed.model = messageData.model;
        parsed.usage = messageData.usage;
    } else if (msgType === 'user') {
        const messageData = rawMessage.message || {};
        const contentList = messageData.content || [];
        
        if (contentList.length > 0) {
            const firstContent = contentList[0];
            if (firstContent.type === 'tool_result') {
                parsed.tool_output = firstContent.content || '';
                parsed.content = `工具结果: ${parsed.tool_output.substring(0, 100)}...`;
                if (firstContent.is_error) {
                    parsed.error = parsed.tool_output;
                }
            } else {
                parsed.content = String(firstContent.content || '');
            }
        }
        
        parsed.role = 'user';
    } else if (msgType === 'result') {
        parsed.content = rawMessage.result || '';
        parsed.usage = rawMessage.usage;
        if (rawMessage.is_error) {
            parsed.error = parsed.content;
        }
    }
    
    return parsed;
}

// 创建标准响应格式 - 匹配前端期望的格式
function createStandardResponse(requestId, query = '', typeName = 'content', options = {}) {
    // 前端期望的基础格式
    const base = {
        requestId: requestId,
        query: query,
        searchResult: { query: [], docs: [] },
        answer: options.answer || options.content || '',
        isFinal: options.isFinal || false,
        type: typeName,
        agent: 'Claude Code Agent',
        timestamp: new Date().toISOString(),
        // 前端期望的字段
        content: options.content || options.answer || '',
        messageType: 'text'
    };
    
    // 根据类型添加特定字段
    if (typeName === 'reasoning') {
        base.content = options.content || '';
        base.item_id = options.item_id || 'claude_code';
        base.reasoningId = options.reasoningId || 'claude_code';
    } else if (typeName === 'tool_call') {
        base.content = options.content || '';
        base.toolName = options.toolName || 'unknown_tool';
        base.item_id = options.item_id || options.toolName || 'unknown_tool';
        base.toolStatus = options.toolStatus || 'calling';
        base.toolInput = options.toolInput || {};
        base.toolOutput = options.toolOutput || '';
        base.is_error = options.is_error || false;
    } else if (typeName === 'content') {
        base.answer = options.answer || options.content || '';
        base.content = options.content || options.answer || '';
        base.isFinal = true;
    }
    
    // 添加其他选项
    Object.keys(options).forEach(key => {
        if (!base.hasOwnProperty(key)) {
            base[key] = options[key];
        }
    });
    
    return base;
}

// CLI执行函数 - 支持实时输出捕获
function executeCLI(toolType, query, config, res, requestId) {
    return new Promise((resolve, reject) => {
        let command, args, fullCommand;
        
        if (toolType === 'claude_code') {
            // Claude Code命令 - 使用完整命令字符串
            command = 'ccr';
            args = [
                'code',
                '-p',
                '--output-format', 'stream-json',
                '--verbose',
                `"${query}"`  // 给 query 加引号
            ];
            fullCommand = `${command} ${args.slice(0, -1).join(' ')} "${query}"`;  // 确保引号正确
            
            // 添加配置参数
            if (config && config.claude_config) {
                // 可以根据需要添加更多Claude Code配置
            }
            
            console.log(`🔍 Claude Code环境检查:`);
            console.log(`   - 命令路径: ${command}`);
            console.log(`   - 参数: ${args.join(' ')}`);
            console.log(`   - 完整命令: ${fullCommand}`);
            console.log(`   - 工作目录: ${process.cwd()}`);
        } else if (toolType === 'codesouler') {
            // CodeSouler命令
            command = 'codesouler';
            args = [
                'chat',
                '-o', 'stream-json'
            ];
            
            // 添加配置参数
            // if (config && config.codesouler_config) {
            //     if (config.codesouler_config.api_key) {
            //         args.push('--api-key', config.codesouler_config.api_key);
            //     }
            //     if (config.codesouler_config.api_base) {
            //         args.push('--api-base', config.codesouler_config.api_base);
            //     }
            //     if (config.codesouler_config.model) {
            //         args.push('--model', config.codesouler_config.model);
            //     }
            //     if (config.codesouler_config.mcp_headers) {
            //         args.push('--mcp-headers', config.codesouler_config.mcp_headers);
            //     }
            // }

            // 使用环境变量或默认配置
            const defaultConfig = {
                api_key: process.env.CODESOULER_API_KEY || 'your-api-key-here',
                api_base: process.env.CODESOULER_API_BASE || 'https://your-api-base-url',
                model: process.env.CODESOULER_MODEL || 'deepseek-v3.1',
                mcp_headers: process.env.CODESOULER_MCP_HEADERS || 'get_available_tools:token=your-token-here,user_uuid=your-uuid,user_name=your-name,user_token=your-user-token'
            };

            args.push('--api-key', defaultConfig.api_key);
            args.push('--api-base', defaultConfig.api_base);
            args.push('--model', defaultConfig.model);
            args.push('--mcp-headers', defaultConfig.mcp_headers);
            
            // 添加查询内容
            args.push(`"${query}"`);
            fullCommand = `${command} ${args.join(' ')}`;
        } else {
            reject(new Error(`不支持的工具类型: ${toolType}`));
            return;
        }
        
        console.log(`🚀 执行CLI命令: ${fullCommand}`);
        console.log(`📁 工作目录: ${process.cwd()}`);
        console.log(`🔧 环境变量PATH: ${process.env.PATH}`);
        
        // 不发送开始执行的状态消息，直接开始处理
        
        // 对于 Claude Code，使用混合方案：execSync 获取输出 + 模拟流式传输
        if (toolType === 'claude_code') {
            console.log(`🔧 使用混合方案执行 Claude Code (execSync + 流式模拟)`);
            
            try {
                const output = execSync(fullCommand, {
                    env: {
                        ...process.env,
                        PYTHONUNBUFFERED: '1',
                        NODE_NO_READLINE: '1',
                        FORCE_COLOR: '0'
                    },
                    encoding: 'utf8',
                    maxBuffer: 1024 * 1024 * 10, // 10MB buffer
                    timeout: 120000 // 120秒超时
                });
                
                console.log(`📥 CLI完整输出: ${output.substring(0, 500)}...`);
                
                // 解析输出并实现真正的流式传输
                const lines = output.split('\n').filter(line => line.trim());
                let messageCount = 0;
                
                // 使用 setInterval 模拟流式传输，每100ms发送一条消息
                let lineIndex = 0;
                const streamInterval = setInterval(() => {
                    if (lineIndex >= lines.length) {
                        clearInterval(streamInterval);
                        // 发送结束标记
                        res.write('data: [DONE]\n\n');
                        res.end();
                        console.log(`CLI进程完成，消息数量: ${messageCount}`);
                        resolve();
                        return;
                    }
                    
                    const line = lines[lineIndex++];
                    if (line.trim()) {
                        messageCount++;
                        console.log(`📨 流式发送第${messageCount}条消息: ${line.substring(0, 100)}...`);
                        
                        try {
                            const jsonData = JSON.parse(line);
                            
                            // 解析消息
                            const parsedMessage = parseMessage('claude_code', jsonData);
                            
                            // 只发送有实际内容的消息
                            if (parsedMessage.content && parsedMessage.content.trim()) {
                                // 根据消息类型生成相应的响应
                                let responseType = 'reasoning';
                                let responseContent = parsedMessage.content;
                                
                                // 如果是工具调用，生成工具调用响应
                                if (parsedMessage.tool_name) {
                                    responseType = 'tool_call';
                                    responseContent = `## 工具调用\n\n**工具名称**: ${parsedMessage.tool_name}\n`;
                                    if (parsedMessage.tool_input) {
                                        responseContent += `\n**工具输入**:\n\`\`\`json\n${JSON.stringify(parsedMessage.tool_input, null, 2)}\n\`\`\`\n`;
                                    }
                                }
                                
                                const streamResponse = createStandardResponse(
                                    requestId,
                                    query,
                                    responseType,
                                    {
                                        content: responseContent,
                                        toolName: parsedMessage.tool_name,
                                        toolInput: parsedMessage.tool_input,
                                        toolStatus: parsedMessage.tool_name ? 'calling' : undefined,
                                        parsedMessage: parsedMessage,
                                        rawData: jsonData,
                                        isFinal: false
                                    }
                                );
                                res.write(`data: ${JSON.stringify(streamResponse)}\n\n`);
                                console.log(`✅ 流式发送消息${messageCount}: ${parsedMessage.type || 'unknown'}`);
                            }
                            
                        } catch (e) {
                            console.log(`⚠️ JSON解析失败: ${e.message}, 原始内容: ${line.substring(0, 100)}`);
                            // 如果不是JSON，作为普通输出处理
                            const textResponse = createStandardResponse(
                                requestId,
                                query,
                                'reasoning',
                                {
                                    content: line,
                                    isFinal: false
                                }
                            );
                            res.write(`data: ${JSON.stringify(textResponse)}\n\n`);
                        }
                    }
                }, 100); // 每100ms发送一条消息
                
            } catch (error) {
                console.error(`❌ CLI执行错误: ${error.message}`);
                
                const errorResponse = createStandardResponse(
                    requestId,
                    query,
                    'content',
                    {
                        answer: `CLI执行错误: ${error.message}`,
                        error: error.message,
                        isFinal: true
                    }
                );
                res.write(`data: ${JSON.stringify(errorResponse)}\n\n`);
                res.write('data: [DONE]\n\n');
                res.end();
                
                reject(error);
            }
            
            return; // 提前返回，不执行下面的 spawn 逻辑
        }
        
        // 对于其他工具（如 codesouler），使用 spawn 实现真正的流式处理
        console.log(`🔧 使用 spawn 流式执行 ${toolType}`);
        
        const childProcess = spawn(command, args, {
            stdio: ['pipe', 'pipe', 'pipe'],
            shell: true,  // 使用shell执行，确保环境变量正确
            env: {
                ...process.env,
                PYTHONUNBUFFERED: '1',
                NODE_NO_READLINE: '1',
                FORCE_COLOR: '0'
            }  // 继承环境变量并禁用缓冲
        });
        
        console.log(`🔧 子进程PID: ${childProcess.pid}`);
        console.log(`🔧 子进程已连接: stdout=${!!childProcess.stdout}, stderr=${!!childProcess.stderr}`);
        
        let outputBuffer = '';
        let hasError = false;
        let messageCount = 0;
        let processTimeout;
        
        // 设置超时机制
        const timeoutMs = 30000; // 30秒超时
        processTimeout = setTimeout(() => {
            console.log(`⏰ CLI进程超时 (${timeoutMs/1000}秒)，强制结束`);
            childProcess.kill('SIGTERM');
            
            const timeoutResponse = createStandardResponse(
                requestId,
                query,
                'content',
                {
                    answer: `CLI执行超时 (${timeoutMs/1000}秒)`,
                    isFinal: true,
                    hasError: true
                }
            );
            res.write(`data: ${JSON.stringify(timeoutResponse)}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
            
            reject(new Error(`CLI执行超时`));
        }, timeoutMs);
        
        // 处理标准输出
        childProcess.stdout.on('data', (data) => {
            const chunk = data.toString();
            console.log(`📥 CLI输出块: ${chunk.substring(0, 200)}...`);
            outputBuffer += chunk;
            
            // 尝试解析JSON行
            const lines = outputBuffer.split('\n');
            outputBuffer = lines.pop() || ''; // 保留最后一个不完整的行
            
            lines.forEach(line => {
                if (line.trim()) {
                    messageCount++;
                    console.log(`📨 处理第${messageCount}条消息: ${line.substring(0, 100)}...`);
                    
                    try {
                        const jsonData = JSON.parse(line);
                        
                        // 解析消息
                        const parsedMessage = parseMessage('codesouler', jsonData);
                        
                        // 只发送有实际内容的消息
                        if (parsedMessage.content && parsedMessage.content.trim()) {
                            const streamResponse = createStandardResponse(
                                requestId,
                                query,
                                'reasoning',
                                {
                                    content: parsedMessage.content,
                                    parsedMessage: parsedMessage,
                                    rawData: jsonData,
                                    isFinal: false
                                }
                            );
                            res.write(`data: ${JSON.stringify(streamResponse)}\n\n`);
                            console.log(`✅ 发送消息${messageCount}: ${parsedMessage.type || 'unknown'}`);
                        }
                        
                    } catch (e) {
                        console.log(`⚠️ JSON解析失败: ${e.message}, 原始内容: ${line.substring(0, 100)}`);
                        // 如果不是JSON，作为普通输出处理
                        const textResponse = createStandardResponse(
                            requestId,
                            query,
                            'reasoning',
                            {
                                content: line,
                                isFinal: false
                            }
                        );
                        res.write(`data: ${JSON.stringify(textResponse)}\n\n`);
                    }
                }
            });
        });
        
        // 处理标准错误
        childProcess.stderr.on('data', (data) => {
            const errorText = data.toString();
            console.error(`❌ CLI错误输出: ${errorText}`);
            
            const errorResponse = createStandardResponse(
                requestId,
                query,
                'cli_error',
                {
                    content: `CLI错误: ${errorText}`,
                    error: errorText,
                    isFinal: false
                }
            );
            res.write(`data: ${JSON.stringify(errorResponse)}\n\n`);
            hasError = true;
        });
        
        // 处理进程结束
        childProcess.on('close', (code) => {
            console.log(`CLI进程结束，退出码: ${code}，消息数量: ${messageCount}`);
            
            // 清理超时定时器
            if (processTimeout) {
                clearTimeout(processTimeout);
            }
            
            const finalResponse = createStandardResponse(
                requestId,
                query,
                'cli_complete',
                {
                    content: hasError ? 'CLI执行完成（有错误）' : `CLI执行完成，处理了${messageCount}条消息`,
                    exitCode: code,
                    hasError: hasError,
                    messageCount: messageCount,
                    isFinal: true
                }
            );
            res.write(`data: ${JSON.stringify(finalResponse)}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
            
            if (code === 0 && !hasError) {
                resolve();
            } else {
                reject(new Error(`CLI执行失败，退出码: ${code}`));
            }
        });
        
        // 处理进程错误
        childProcess.on('error', (error) => {
            console.error(`❌ CLI进程错误: ${error.message}`);
            
            // 清理超时定时器
            if (processTimeout) {
                clearTimeout(processTimeout);
            }
            
            const errorResponse = createStandardResponse(
                requestId,
                query,
                'error',
                {
                    content: `CLI进程错误: ${error.message}`,
                    error: error.message,
                    isFinal: true
                }
            );
            res.write(`data: ${JSON.stringify(errorResponse)}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
            
            reject(error);
        });
    });
}

// 统一的CodeSouler API端点 - 支持CLI执行
app.post('/api/v1/csgbot/codesouler', (req, res) => {
    console.log('🎯 收到CodeSouler API调用');
    
    // 设置SSE头部
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
    });
    
    try {
        // 支持两种请求格式
        // 格式1: 旧格式 - 解析已有消息
        // 格式2: 新格式 - 执行CLI命令
        const {
            request_id,
            query,
            message_type,    // 旧格式
            raw_message,     // 旧格式
            tool_type,       // 新格式
            tool_config,     // 新格式
            session_id
        } = req.body;
        
        if (!request_id || !query) {
            const errorResponse = createStandardResponse(
                request_id || 'unknown',
                query || '',
                'error',
                {
                    content: '缺少必需参数: request_id, query',
                    error: '参数验证失败',
                    isFinal: true
                }
            );
            res.write(`data: ${JSON.stringify(errorResponse)}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
            return;
        }
        
        // 判断使用哪种模式
        if (tool_type && (tool_type === 'claude_code' || tool_type === 'codesouler')) {
            // 新格式: 执行CLI命令
            console.log(`🚀 执行CLI模式: ${tool_type}`);
            
            executeCLI(tool_type, query, tool_config, res, request_id)
                .catch(error => {
                    console.error('CLI执行错误:', error);
                    // 错误已在executeCLI中处理
                });
                
        } else if (message_type && raw_message) {
            // 旧格式: 解析已有消息
            console.log(`📝 解析消息模式: ${message_type}`);
            
            // 解析消息
            const parsedMessage = parseMessage(message_type, raw_message);
            
            // 发送解析进度
            const progressResponse = createStandardResponse(
                request_id,
                query,
                'parsing',
                {
                    content: `正在解析${message_type}消息...`,
                    isFinal: false
                }
            );
            res.write(`data: ${JSON.stringify(progressResponse)}\n\n`);
            
            // 模拟处理延迟
            setTimeout(() => {
                // 发送解析结果
                const resultResponse = createStandardResponse(
                    request_id,
                    query,
                    'parsed_message',
                    {
                        content: '消息解析完成',
                        parsedMessage: parsedMessage,
                        isFinal: false
                    }
                );
                res.write(`data: ${JSON.stringify(resultResponse)}\n\n`);
                
                setTimeout(() => {
                    // 发送完成标记
                    const finalResponse = createStandardResponse(
                        request_id,
                        query,
                        'content',
                        {
                            content: '解析完成',
                            isFinal: true
                        }
                    );
                    res.write(`data: ${JSON.stringify(finalResponse)}\n\n`);
                    res.write('data: [DONE]\n\n');
                    res.end();
                    
                    console.log(`✅ CodeSouler API调用完成: ${request_id}`);
                }, 100);
            }, 100);
            
        } else {
            // 参数不完整
            const errorResponse = createStandardResponse(
                request_id,
                query,
                'error',
                {
                    content: '请求格式错误。需要提供 (tool_type + tool_config) 或 (message_type + raw_message)',
                    error: '参数验证失败',
                    isFinal: true
                }
            );
            res.write(`data: ${JSON.stringify(errorResponse)}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
        }
        
    } catch (error) {
        console.error('CodeSouler API处理错误:', error);
        const errorResponse = createStandardResponse(
            req.body?.request_id || 'unknown',
            req.body?.query || '',
            'error',
            {
                content: `解析错误: ${error.message}`,
                error: error.message,
                isFinal: true
            }
        );
        res.write(`data: ${JSON.stringify(errorResponse)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
    }
});

// OPTIONS预检请求处理
app.options('/api/v1/csgbot/codesouler', (req, res) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.sendStatus(200);
});

// 启动HTTP服务器
app.listen(PORT, () => {
    console.log(`🚀 HTTP服务器运行在 http://localhost:${PORT}`);
    console.log(`📡 SSE流式端点: http://localhost:${PORT}/api/stream`);
    console.log(`📱 打开浏览器访问: http://localhost:${PORT}`);
    console.log('');
    console.log('📡 API端点:');
    console.log(`   POST http://localhost:${PORT}/api/messages - 发送消息`);
    console.log(`   GET  http://localhost:${PORT}/api/stream - SSE流式连接`);
    console.log(`   GET  http://localhost:${PORT}/api/status - 服务器状态`);
    console.log(`   POST http://localhost:${PORT}/api/clear - 清空消息`);
    console.log(`   POST http://localhost:${PORT}/api/test - 发送测试消息`);
    console.log('');
    console.log('🎯 统一CodeSouler API (供其他Web系统调用):');
    console.log(`   POST http://localhost:${PORT}/api/v1/csgbot/codesouler - 流式消息解析`);
    console.log('   支持Claude Code和CodeSouler两种消息格式');
    console.log('   返回Server-Sent Events流式响应');
});

// 优雅关闭
process.on('SIGINT', () => {
    console.log('\n🛑 正在关闭服务器...');
    
    // 通知所有客户端服务器即将关闭
    broadcastToClients({
        type: 'server_shutdown',
        message: '服务器即将关闭',
        timestamp: new Date().toISOString()
    });
    
    // 关闭所有SSE连接
    sseClients.forEach(client => {
        try {
            client.end();
        } catch (error) {
            console.error('关闭SSE连接失败:', error);
        }
    });
    
    console.log('✅ SSE服务器已关闭');
    process.exit(0);
});