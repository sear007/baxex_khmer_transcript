/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { motion, AnimatePresence } from "motion/react";
import { 
  Upload, 
  FileAudio, 
  FileText, 
  Zap, 
  ShieldCheck,
  ArrowRight,
  Info,
  HelpCircle,
  ChevronDown,
  Loader2,
  AlertCircle,
  CheckCircle2
} from "lucide-react";
import React, { useState, useRef, useEffect } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";
import { GoogleGenAI } from "@google/genai";

export default function App() {
  const [isDragging, setIsDragging] = useState(false);
  const [activeFaq, setActiveFaq] = useState<number | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "processing" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const [srtContent, setSrtContent] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ffmpegRef = useRef(new FFmpeg());

  useEffect(() => {
    // Check for SharedArrayBuffer support
    if (typeof SharedArrayBuffer === "undefined") {
      console.error("SharedArrayBuffer is not available. Ensure COOP/COEP headers are set.");
      setErrorMessage("កម្មវិធីរុករករបស់អ្នកមិនគាំទ្របច្ចេកវិទ្យាចាំបាច់ (SharedArrayBuffer) ទេ។ សូមប្រើ Chrome ឬ Edge ជំនាន់ចុងក្រោយ។");
      setStatus("error");
    }
  }, []);

  const faqs = [
    {
      q: "តើខ្ញុំអាចបំប្លែងឯកសារអ្វីខ្លះ?",
      a: "អ្នកអាចបំប្លែងឯកសារសំឡេងដូចជា MP3, WAV, M4A និងឯកសារវីដេអូ MP4 ផងដែរ។"
    },
    {
      q: "តើវាចំណាយពេលប៉ុន្មាន?",
      a: "ជាមធ្យម ការបំប្លែងសំឡេង ១ម៉ោង ចំណាយពេលត្រឹមតែ ៥ ទៅ ១០ នាទីប៉ុណ្ណោះ។"
    },
    {
      q: "តើឯកសាររបស់ខ្ញុំមានសុវត្ថិភាពដែរឬទេ?",
      a: "បាទ! ឯកសាររបស់អ្នកត្រូវបានរក្សាទុកជាសម្ងាត់បំផុត និងត្រូវបានលុបចោលវិញដោយស្វ័យប្រវត្តិក្រោយពេលបំប្លែងរួច។"
    }
  ];

  const loadFFmpeg = async () => {
    console.log("Loading FFmpeg...");
    const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";
    const ffmpeg = ffmpegRef.current;
    
    ffmpeg.on("log", ({ message }) => {
      console.log("FFmpeg Log:", message);
    });
    
    ffmpeg.on("progress", ({ progress }) => {
      const p = Math.round(progress * 100);
      console.log("FFmpeg Progress:", p + "%");
      setProgress(p);
    });

    try {
      console.log("Fetching FFmpeg core files...");
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      });
      console.log("FFmpeg loaded successfully.");
    } catch (err) {
      console.error("Failed to load FFmpeg:", err);
      throw new Error("មិនអាចទាញយកសមាសភាគបំប្លែងសំឡេងបានទេ។ សូមពិនិត្យមើលការភ្ជាប់អ៊ីនធឺណិតរបស់អ្នក។");
    }
  };

  const handleFile = async (file: File) => {
    if (!file) return;

    // Reset state
    setStatus("loading");
    setErrorMessage("");
    setProgress(0);

    console.log("Handling file:", file.name, file.type, file.size);

    // Validate file type
    const validTypes = ["audio/mpeg", "audio/wav", "audio/x-m4a", "audio/mp4", "video/mp4"];
    if (!validTypes.includes(file.type) && !file.name.endsWith(".mp3") && !file.name.endsWith(".wav") && !file.name.endsWith(".m4a")) {
      setStatus("error");
      setErrorMessage("សូមជ្រើសរើសឯកសារសំឡេងដែលត្រឹមត្រូវ (MP3, WAV, M4A)។");
      return;
    }

    // Check duration
    try {
      console.log("Checking audio duration...");
      const audio = new Audio();
      audio.src = URL.createObjectURL(file);
      await new Promise((resolve, reject) => {
        audio.onloadedmetadata = () => {
          console.log("Audio duration:", audio.duration);
          if (audio.duration > 300) { // 5 minutes = 300 seconds
            reject(new Error("ឯកសារសំឡេងមិនអាចលើសពី ៥ នាទីបានទេ។"));
          }
          resolve(true);
        };
        audio.onerror = () => reject(new Error("មិនអាចអានឯកសារបានទេ។"));
      });
    } catch (err: any) {
      console.error("Duration check failed:", err);
      setStatus("error");
      setErrorMessage(err.message);
      return;
    }

    // Process with FFmpeg
    try {
      const ffmpeg = ffmpegRef.current;
      
      if (!ffmpeg.loaded) {
        setStatus("loading");
        await loadFFmpeg();
      }

      setStatus("processing");
      console.log("Writing file to FFmpeg FS...");
      const inputName = "input" + file.name.substring(file.name.lastIndexOf("."));
      const arrayBuffer = await file.arrayBuffer();
      await ffmpeg.writeFile(inputName, new Uint8Array(arrayBuffer));
      
      console.log("Starting FFmpeg execution...");
      // Convert to 16kHz mono WAV for optimal transcription
      await ffmpeg.exec(["-i", inputName, "-ar", "16000", "-ac", "1", "output.wav"]);
      
      console.log("Reading output file...");
      const data = await ffmpeg.readFile("output.wav");
      const uint8Array = data as Uint8Array;
      console.log("Processed audio size:", uint8Array.length);

      // Transcription with Gemini
      console.log("Starting transcription with Gemini...");
      setProgress(90); // Artificial progress for transcription step
      
      // Convert Uint8Array to base64 using FileReader (more efficient for large files)
      const base64Audio = await new Promise<string>((resolve, reject) => {
        const blob = new Blob([uint8Array], { type: "audio/wav" });
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          const base64 = result.split(",")[1];
          resolve(base64);
        };
        reader.onerror = () => reject(new Error("មិនអាចបំប្លែងទិន្នន័យសំឡេងបានទេ។"));
        reader.readAsDataURL(blob);
      });

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              { text: "Please transcribe this audio into Khmer and format the output as an SRT file. Provide ONLY the SRT content, no preamble or explanation. Ensure the timestamps are accurate." },
              {
                inlineData: {
                  mimeType: "audio/wav",
                  data: base64Audio
                }
              }
            ]
          }
        ]
      });

      const srt = response.text;
      if (!srt) throw new Error("មិនអាចបង្កើតអត្ថបទរត់បានទេ។");
      
      setSrtContent(srt);
      setProgress(100);
      setStatus("success");
    } catch (err: any) {
      console.error("Processing error:", err);
      setStatus("error");
      setErrorMessage(err.message || "មានបញ្ហាក្នុងការបំប្លែងឯកសារ។ សូមព្យាយាមម្តងទៀត។");
    }
  };

  const downloadSrt = () => {
    if (!srtContent) return;
    const blob = new Blob([srtContent], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "subtitle.srt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    handleFile(file);
  };

  const onFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#1a1a1a] font-sans selection:bg-blue-100 selection:text-blue-900 scroll-smooth">
      {/* Hidden File Input */}
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={onFileSelect} 
        className="hidden" 
        accept="audio/*,video/mp4"
      />

      {/* Header */}
      <header className="fixed top-0 w-full bg-white/80 backdrop-blur-md z-50 border-b border-slate-100">
        <div className="max-w-5xl mx-auto px-6 h-20 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-lg">K</span>
            </div>
            <span className="text-xl font-bold tracking-tight">KT</span>
          </div>
          <nav className="hidden sm:flex gap-8 text-sm font-medium text-slate-500">
            <a href="#home" className="hover:text-blue-600 transition-colors">ទំព័រដើម</a>
            <a href="#about" className="hover:text-blue-600 transition-colors">អំពីយើង</a>
            <a href="#helper" className="hover:text-blue-600 transition-colors">ជំនួយ</a>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <main id="home" className="max-w-4xl mx-auto px-6 pt-40 pb-32 text-center">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <h1 className="text-4xl sm:text-6xl font-bold mb-6 leading-tight">
            KT <span className="text-blue-600">BAXEX</span>
          </h1>
          <p className="text-lg sm:text-xl text-slate-500 mb-12 max-w-2xl mx-auto leading-relaxed">
            សេវាកម្មបំប្លែងសំឡេងទៅជាអត្ថបទរត់ (SRT) ជាភាសាខ្មែរដោយស្វ័យប្រវត្តិ ផ្តល់ជូនដោយ <span className="font-bold text-slate-900">BAXEX</span>។
          </p>
        </motion.div>

        {/* Upload Area */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className={`relative group rounded-3xl border-2 border-dashed transition-all duration-300 p-12 lg:p-20 ${
            isDragging 
              ? "border-blue-600 bg-blue-50/50" 
              : "border-slate-200 bg-white hover:border-blue-400 hover:bg-slate-50/50 shadow-sm"
          }`}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
        >
          <AnimatePresence mode="wait">
            {status === "idle" || status === "error" ? (
              <motion.div 
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center"
              >
                <div className="w-20 h-20 rounded-2xl bg-blue-50 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300">
                  <Upload className="w-10 h-10 text-blue-600" />
                </div>
                <h3 className="text-2xl font-bold mb-2">សូមដាក់ឯកសារសំឡេងនៅទីនេះ</h3>
                <p className="text-slate-400 mb-8">គាំទ្រ MP3, WAV, M4A (អតិបរមា ៥ នាទី)</p>
                
                {status === "error" && (
                  <div className="mb-6 p-4 bg-red-50 text-red-600 rounded-xl flex items-center gap-2 text-sm">
                    <AlertCircle className="w-4 h-4" />
                    {errorMessage}
                  </div>
                )}

                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="bg-blue-600 text-white px-10 py-4 rounded-full text-lg font-bold hover:bg-blue-700 transition-all shadow-lg shadow-blue-200 flex items-center gap-3"
                >
                  ជ្រើសរើសឯកសារ <ArrowRight className="w-5 h-5" />
                </button>
              </motion.div>
            ) : status === "loading" || status === "processing" ? (
              <motion.div 
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center"
              >
                <div className="relative w-24 h-24 mb-8">
                  <Loader2 className="w-24 h-24 text-blue-600 animate-spin" />
                  <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-blue-600">
                    {progress}%
                  </div>
                </div>
                <h3 className="text-2xl font-bold mb-2">
                  {status === "loading" ? "កំពុងរៀបចំ..." : "កំពុងបំប្លែងសំឡេង..."}
                </h3>
                <p className="text-slate-400">សូមរង់ចាំមួយភ្លែត កុំបិទផ្ទាំងនេះ</p>
              </motion.div>
            ) : (
              <motion.div 
                key="success"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center"
              >
                <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mb-6">
                  <CheckCircle2 className="w-10 h-10 text-green-600" />
                </div>
                <h3 className="text-2xl font-bold mb-2 text-green-600">បំប្លែងបានជោគជ័យ!</h3>
                <p className="text-slate-500 mb-8">ឯកសាររបស់អ្នកត្រូវបានរៀបចំរួចរាល់។</p>
                <div className="flex flex-col gap-4">
                  <button 
                    onClick={downloadSrt}
                    className="bg-green-600 text-white px-10 py-4 rounded-full text-lg font-bold hover:bg-green-700 transition-all shadow-lg shadow-green-200 flex items-center gap-3"
                  >
                    ទាញយកឯកសារ SRT <FileText className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={() => {
                      setStatus("idle");
                      setSrtContent(null);
                    }}
                    className="text-blue-600 font-bold hover:underline"
                  >
                    បំប្លែងឯកសារផ្សេងទៀត
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </main>

      {/* About Section */}
      <section id="about" className="py-24 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center">
              <Info className="w-5 h-5 text-blue-600" />
            </div>
            <h2 className="text-3xl font-bold">អំពី KT</h2>
          </div>
          <div className="prose prose-slate max-w-none">
            <p className="text-lg text-slate-600 leading-relaxed mb-6">
              KT គឺជាផ្នែកមួយនៃប្រព័ន្ធអេកូឡូស៊ី BAXEX ដែលផ្តោតលើការផ្តល់ជូននូវបច្ចេកវិទ្យា AI ទំនើបសម្រាប់ភាសាខ្មែរ។ គោលបំណងរបស់យើងគឺជួយសម្រួលដល់អ្នកផលិតមាតិកា គ្រូបង្រៀន និងអ្នកសារព័ត៌មាន ក្នុងការបំប្លែងសំឡេងទៅជាអត្ថបទយ៉ាងឆាប់រហ័ស និងមានប្រសិទ្ធភាព។
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 mt-12">
              <div className="p-6 rounded-2xl bg-slate-50 border border-slate-100">
                <h4 className="font-bold mb-2">ចក្ខុវិស័យ</h4>
                <p className="text-sm text-slate-500">ក្លាយជាវេទិកាឈានមុខគេក្នុងការបំប្លែងភាសាខ្មែរតាមរយៈបច្ចេកវិទ្យា AI។</p>
              </div>
              <div className="p-6 rounded-2xl bg-slate-50 border border-slate-100">
                <h4 className="font-bold mb-2">បេសកកម្ម</h4>
                <p className="text-sm text-slate-500">ផ្តល់ជូននូវឧបករណ៍បច្ចេកវិទ្យាដែលងាយស្រួលប្រើ និងមានតម្លៃសមរម្យសម្រាប់ប្រជាជនកម្ពុជា។</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Helper Section */}
      <section id="helper" className="py-24">
        <div className="max-w-4xl mx-auto px-6">
          <div className="flex items-center gap-3 mb-12">
            <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center">
              <HelpCircle className="w-5 h-5 text-blue-600" />
            </div>
            <h2 className="text-3xl font-bold">ជំនួយ និងសំណួរដែលសួរញឹកញាប់</h2>
          </div>
          <div className="space-y-4">
            {faqs.map((faq, i) => (
              <div key={i} className="bg-white rounded-2xl border border-slate-100 overflow-hidden">
                <button 
                  onClick={() => setActiveFaq(activeFaq === i ? null : i)}
                  className="w-full px-8 py-6 flex justify-between items-center text-left hover:bg-slate-50 transition-colors"
                >
                  <span className="font-bold">{faq.q}</span>
                  <ChevronDown className={`w-5 h-5 text-slate-400 transition-transform ${activeFaq === i ? "rotate-180" : ""}`} />
                </button>
                {activeFaq === i && (
                  <div className="px-8 pb-6 text-slate-500 text-sm leading-relaxed">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
          
          <div className="mt-16 p-8 rounded-3xl bg-blue-600 text-white flex flex-col sm:flex-row justify-between items-center gap-8">
            <div className="text-center sm:text-left">
              <h3 className="text-xl font-bold mb-2">ត្រូវការជំនួយបន្ថែម?</h3>
              <p className="text-blue-100">ក្រុមការងារយើងត្រៀបខ្លួនជួយអ្នកជានិច្ច។</p>
            </div>
            <button className="bg-white text-blue-600 px-8 py-3 rounded-full font-bold hover:bg-blue-50 transition-all">
              ទាក់ទងមកយើង
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 border-t border-slate-100 text-center">
        <div className="max-w-4xl mx-auto px-6 flex flex-col sm:flex-row justify-between items-center gap-4">
          <p className="text-slate-400 text-sm">© ២០២៦ KT - ផ្តល់ជូនដោយ <a href="#" className="hover:text-blue-600">BAXEX</a></p>
          <div className="flex gap-6 text-xs text-slate-400">
            <a href="#" className="hover:text-blue-600">គោលការណ៍ឯកជនភាព</a>
            <a href="#" className="hover:text-blue-600">លក្ខខណ្ឌប្រើប្រាស់</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
